// electron-builder afterPack hook.
// When building the Windows app from Linux/macOS, electron-builder needs Wine to set the .exe icon and
// file details. This does the same thing in plain JavaScript (resedit) so TheMoon.exe gets the moon icon.
const fs = require('node:fs');
const path = require('node:path');

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32' || process.platform === 'win32') return;

  const { NtExecutable, NtExecutableResource, Resource, Data } = await import('resedit');
  const name = context.packager.appInfo.productFilename;
  const version = context.packager.appInfo.version;
  const exePath = path.join(context.appOutDir, `${name}.exe`);
  const iconPath = path.join(__dirname, '..', 'build', 'icon.ico');

  const exe = NtExecutable.from(fs.readFileSync(exePath), { ignoreCert: true });
  const res = NtExecutableResource.from(exe);

  const icon = Data.IconFile.from(fs.readFileSync(iconPath));
  Resource.IconGroupEntry.replaceIconsForResource(
    res.entries,
    1,
    1033,
    icon.icons.map((item) => item.data),
  );

  const [major, minor, patch] = version.split('.').map((n) => parseInt(n, 10) || 0);
  const lang = { lang: 1033, codepage: 1200 };
  const info = Resource.VersionInfo.fromEntries(res.entries)[0] ?? Resource.VersionInfo.createEmpty();
  info.setFileVersion(major, minor, patch, 0, 1033);
  info.setProductVersion(major, minor, patch, 0, 1033);
  info.setStringValues(lang, {
    CompanyName: 'TheMoon',
    FileDescription: 'TheMoon',
    FileVersion: version,
    InternalName: `${name}.exe`,
    LegalCopyright: 'TheMoon',
    OriginalFilename: `${name}.exe`,
    ProductName: 'TheMoon',
    ProductVersion: version,
  });
  info.outputToResourceEntries(res.entries);

  res.outputResource(exe);
  fs.writeFileSync(exePath, Buffer.from(exe.generate()));
  console.log(`  • set icon and file info on ${name}.exe`);
};
