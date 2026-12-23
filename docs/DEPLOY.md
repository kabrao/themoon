# Putting TheMoon online

This gets TheMoon running on a cloud server (a VPS) with a free domain and HTTPS. Plan on about 30 minutes the first time.

You'll end up with:

- the website at `https://yourname.duckdns.org` (works in any browser, phones included)
- voice, video and screen share running on the same server
- automatic HTTPS that renews itself

Everything runs in Docker, so you don't install Node, Postgres or anything else by hand.

---

## Step 1: Get a VPS

Any provider works (Hetzner, OVH, DigitalOcean, Vultr, Linode…). Pick:

- **Ubuntu 24.04 LTS** (Debian 12 or 13 is fine too)
- **2 GB of RAM** or more. 1 GB works if you add swap (step 3), but the first build will be slow.
- **20 GB of disk** or more
- A datacenter close to you and your friends. Closer = less voice delay. If you're all around Ottawa/Gatineau, Montreal, Beauharnois (OVH) or US East are good picks.

When it's ready, write down its **public IPv4 address** (something like `203.0.113.45`). You'll need it a few times.

## Step 2: Get a free domain with DuckDNS

Mic, camera and screen share only work over HTTPS, and HTTPS needs a domain. DuckDNS gives you one for free.

1. Go to [duckdns.org](https://www.duckdns.org) and sign in (GitHub, Google or Reddit works).
2. Type the name you want under **domains**, like `themoon`, and click **add domain**.
3. In the **current ip** box next to your new domain, **replace the IP with your VPS IP** from step 1, then click **update ip**.
   (DuckDNS fills in the IP of the computer you're browsing from. That's your home internet, not the server, so make sure you change it.)
4. Check it worked. On your laptop run `ping themoon.duckdns.org` and make sure it shows your VPS IP. It can take a minute or two.

Your VPS IP doesn't change, so you don't need the DuckDNS "update" scripts.

> **Shortcut:** after step 2, you can skip steps 3, 4 and 6. Upload the project to a fresh Ubuntu server and run
> `sudo bash deploy/install.sh themoon.duckdns.org` (with your domain) from the `themoon` folder.
> It updates the server, installs Docker, opens the firewall and starts TheMoon in one go.
> You still need to check your provider's own firewall (step 4).

## Step 3: Log in and install Docker

From your laptop's terminal:

```bash
ssh root@YOUR_VPS_IP
```

(Some providers give you a user like `ubuntu` instead of `root`. If so, use `ssh ubuntu@YOUR_VPS_IP` and put `sudo` in front of the commands below.)

Update the server and install Docker:

```bash
apt update && apt upgrade -y
curl -fsSL https://get.docker.com | sh
apt install -y unzip
```

**Only if your VPS has less than 2 GB of RAM**, add some swap so the build doesn't run out of memory:

```bash
fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab
```

## Step 4: Open the ports

TheMoon needs these ports open to the internet:

| Port | Used for |
| --- | --- |
| 22 / TCP | SSH, so you can still log in |
| 80 / TCP | getting the HTTPS certificate, then redirecting to HTTPS |
| 443 / TCP | the website and app |
| 443 / UDP | faster loading with HTTP/3 (optional but nice) |
| 7881 / TCP | voice and video backup route when UDP is blocked |
| 7882 / UDP | voice, video and screen share |

If you use Ubuntu's firewall (ufw):

```bash
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw allow 7881/tcp
ufw allow 7882/udp
ufw enable
```

**Also check your provider's website.** Many (Hetzner, OVH, Oracle, AWS, Google Cloud) have their own firewall in the control panel. If it's turned on, add the same ports there. A blocked 7882/UDP is the #1 reason voice doesn't connect.

## Step 5: Upload TheMoon

From your **laptop** (not the VPS), in the folder where you saved the zip:

```bash
scp themoon-1.0.0.zip root@YOUR_VPS_IP:/root/
```

Then back on the **VPS**:

```bash
cd /root
unzip themoon-1.0.0.zip
cd themoon
chmod +x setup.sh scripts/*.sh
```

(Using GitHub instead? Push the folder to a private repo and `git clone` it on the VPS. That makes updates easier later.)

## Step 6: Run the setup

```bash
./setup.sh
```

It asks three things:

1. **Your domain**, like `themoon.duckdns.org`
2. **App name**. Press Enter to keep "TheMoon".
3. **KLIPY API key** for GIF search. Press Enter to skip for now; step 8 shows how to add it later.

Then it makes random passwords and keys, checks your domain points at the server, and builds everything. The first build takes about 3 to 5 minutes.

When it says **All set!**, you're live.

## Step 7: Create your admin account (do this right away)

Open `https://themoon.duckdns.org` (your domain). The first page asks you to **set up TheMoon**. The account you make here is the admin.

Do this right after setup finishes. Until the admin account exists, anyone who finds the address could claim it.

Then:

1. Click **+** on the left to create a server.
2. Click the server name at the top, then **Invite people**.
3. Send the link to your friends. They open it, make an account and land in your server.

By default, people can only sign up with an invite link. You can change that with `REGISTRATION` in the `.env` file (`invite`, `open` or `closed`).

## Step 8: Turn on GIF search (free)

1. Go to [partner.klipy.com](https://partner.klipy.com) and make an account.
2. Click **Add Platform**, fill in the short form (a name and that it's a chat app is enough), then **Create Key**.
3. On the VPS, open the settings file:

   ```bash
   cd /root/themoon
   nano .env
   ```

   Put your key after `KLIPY_API_KEY=`, then save (Ctrl+O, Enter) and exit (Ctrl+X).
4. Apply it:

   ```bash
   docker compose up -d
   ```

The free test key allows 100 searches a minute and results are cached on the server, which is plenty for a group of friends. GIPHY works too: put a key from [developers.giphy.com](https://developers.giphy.com/dashboard/) in `GIPHY_API_KEY` instead.

---

## Everyday stuff

All of these run on the VPS from the `themoon` folder.

| What | Command |
| --- | --- |
| See if everything is running | `docker compose ps` |
| Watch the app's logs | `docker compose logs -f app` (Ctrl+C to stop) |
| Restart everything | `docker compose restart` |
| Stop everything | `docker compose down` (your data is kept) |
| Start again | `docker compose up -d` |
| Back up now | `./scripts/backup.sh` |
| Update to a new version | `./scripts/update.sh` |
| Go back to the version before the last update | `./scripts/rollback.sh` |

### Voice relay for strict networks

Some school, work and hotel Wi-Fi only lets normal web traffic out, so voice can't reach ports 7881/7882. For them, LiveKit's built-in relay (TURN) runs on port 443 under the name `turn.<your domain>`. Caddy looks at the name each connection asks for and hands relay traffic to LiveKit, so no new firewall ports are needed. Voice tries the direct way first and only uses the relay when that fails.

`setup.sh`, `update.sh` and `release.sh` turn it on by themselves once `turn.<your domain>` points at the server. DuckDNS does that automatically for every name under your subdomain. With your own domain, add a DNS record for `turn.<domain>` first.

| What | Command |
| --- | --- |
| Is it on? | `./scripts/turn.sh status` |
| Turn it on | `./scripts/turn.sh` |
| Turn it off | `./scripts/turn.sh off` |

### Backups

`./scripts/backup.sh` saves the database, all uploads and your settings into `backups/themoon-<date>.tar.gz`. It keeps the 7 newest (and the 5 newest `pre-release` and `pre-restore` ones). It checks there's enough free disk space first and reads the finished backup back to make sure it's good.

To back up every night at 3:30 AM (server time) automatically:

```bash
crontab -e
```

and add this line at the bottom:

```
30 3 * * * cd /root/themoon && ./scripts/backup.sh >> /var/log/themoon-backup.log 2>&1
```

A backup on the same server won't help if the server dies, so copy them to your laptop now and then:

```bash
scp 'root@YOUR_VPS_IP:/root/themoon/backups/*.tar.gz' ~/themoon-backups/
```

On Windows, `scripts\pull-backups.ps1` copies the newest backup to `%USERPROFILE%\TheMoon-backups` (keeps 10). Run it once with `-Schedule` and Windows does it every day by itself:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\pull-backups.ps1 -Schedule
```

Backups contain your `.env` (passwords and keys), so keep them private.

To restore one (this replaces everything currently on the server):

```bash
./scripts/restore.sh backups/themoon-20261127-0330.tar.gz
```

It checks the backup first, saves what's there now as `backups/pre-restore-<date>.tar.gz`, and restores into a separate copy before swapping it in. If something fails along the way, the site is left as it was.

Moving to a new VPS works the same way: do steps 1 to 6 on the new server, copy a backup over, run `restore.sh`, then point DuckDNS at the new IP.

### Updating

If you used git: `./scripts/update.sh` pulls the new code, backs up, rebuilds and restarts.

If you used a zip: upload the new zip, unzip it over the old folder (`unzip -o themoon-x.y.z.zip`), then run `./scripts/update.sh`. Your `.env` and data aren't in the zip, so they're kept.

Database changes are applied automatically when the new version starts.

If the new version misbehaves, `./scripts/rollback.sh` switches back to the one from before (it's kept as the Docker image `themoon-app:prev`). Database changes only go forward: if the older version has trouble with the database after rolling back, also restore the backup taken right before the update (`./scripts/restore.sh backups/pre-release-<date>.tar.gz`, or the newest `themoon-` one if you used `update.sh`).

### Keeping the server itself up to date

Once a month or so:

```bash
apt update && apt upgrade -y
```

Reboot if it asks you to (`reboot`). TheMoon starts back up on its own.

### Friend forgot their password

There's no email, so you make a reset link for them: click the gear at the bottom left, then **Server admin → Accounts**, find them and click **Reset link**. Send them the link. It works once, for 24 hours.

The same page lets you make someone else an admin, or disable an account.

---

## Changing your domain

1. Add the new name on DuckDNS and point it at your VPS IP (same as step 2). Keep the old name too.
2. On the server, edit `.env`: put the new name in `DOMAIN=` and the old one in `OLD_DOMAINS=` (comma separated if there are several).
3. Run `docker compose up -d`. Caddy gets a certificate for the new name, and the old name now redirects to it, so old links and invites still work.
4. Move the voice relay to the new name: `./scripts/turn.sh off && ./scripts/turn.sh`.

Everyone has to log in again on the new address (logins are tied to the domain). The desktop app follows the redirect and remembers the new address by itself, so keep the old name working. Also change `HOME_SERVER` in `desktop/main.js` and release a new app version, so new installs go straight to the new address.

## If something's wrong

**The site doesn't load, or shows a certificate warning**

- Check DuckDNS shows your **VPS** IP: `ping themoon.duckdns.org`
- Check ports 80 and 443 are open (step 4, including your provider's firewall)
- Look at what Caddy says: `docker compose logs caddy`. If DNS was wrong at first, fix DuckDNS and run `docker compose restart caddy`.

**Voice says "connecting" forever, or people can't hear each other**

- Port **7882/UDP** and **7881/TCP** must be open, in ufw *and* in your provider's firewall.
- Look at `docker compose logs livekit`.
- Friends on school or work Wi-Fi sometimes can't connect to voice at all, because those networks block everything except normal web traffic. Text chat still works for them.

**The build fails with "killed" or runs out of memory**

Add swap (step 3), then run `docker compose up -d --build` again.

**GIF picker says GIF search isn't set up**

Add a KLIPY key (step 8) and run `docker compose up -d`.

**Mic or camera doesn't work in the browser**

They only work over `https://`. Make sure you're using the `https://` address, then allow the mic/camera when the browser asks (or click the lock icon next to the address to allow it).

**Something else**

`docker compose logs --tail 100` shows the last lines from everything. The error is usually near the bottom.
