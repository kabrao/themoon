/* Draws the black hole behind the Black hole theme by following light itself: every pixel is a ray
   bent by a black hole's gravity (Schwarzschild), collecting light where it passes through a thin disc
   of hot gas. So the ring over the top and under the bottom is the back of the disc, bent into view,
   not something painted on. Our own picture: nothing here comes from a film or a photo.

     gcc -O3 -ffast-math -fopenmp hole.c -o hole -lm && ./hole 2880 1800 hole.f32 4
     python3 finish.py hole.f32 2880 1800 <repo>/client/public/themes                                  */
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>

typedef double D;
typedef struct { D x, y, z; } V;
static V v(D x, D y, D z) { V a = {x, y, z}; return a; }
static V add(V a, V b, D k) { return v(a.x + b.x * k, a.y + b.y * k, a.z + b.z * k); }
static D dot(V a, V b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
static V cross(V a, V b) { return v(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x); }
static V unit(V a) { D l = sqrt(dot(a, a)); return v(a.x / l, a.y / l, a.z / l); }
static D sm(D a, D b, D x) { D t = (x - a) / (b - a); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); }

static D hash(int x, int y, int z) {
  uint32_t h = (uint32_t)x * 374761393u + (uint32_t)y * 668265263u + (uint32_t)z * 2147483647u;
  h = (h ^ (h >> 13)) * 1274126177u; h ^= h >> 16; h *= 2246822519u; h ^= h >> 13;
  return h / 4294967295.0;
}
static D noise(D x, D y, D z) {
  int X = (int)floor(x), Y = (int)floor(y), Z = (int)floor(z);
  D u = x - X, w = y - Y, t = z - Z, r = 0;
  u = u * u * (3 - 2 * u); w = w * w * (3 - 2 * w); t = t * t * (3 - 2 * t);
  for (int i = 0; i < 8; i++) {
    int a = i & 1, b = i >> 1 & 1, c = i >> 2;
    r += hash(X + a, Y + b, Z + c) * (a ? u : 1 - u) * (b ? w : 1 - w) * (c ? t : 1 - t);
  }
  return r;
}

/* the disc, in units of the hole's own radius */
static const D IN = 2.75, OUT = 13.5;

/* light and thickness of the gas at a point of the disc */
static void gas(D x, D z, D pz, D *rgb, D *alpha) {
  D r = sqrt(x * x + z * z), a = atan2(z, x);
  /* inner gas goes round faster, which draws every clump out into a long streak */
  D turn = a + 26.0 / pow(r, 1.5);
  D cx = cos(turn), cz = sin(turn);
  D s = 0, amp = 0.5, f = 1;
  for (int o = 0; o < 7; o++) {
    s += amp * noise(r * 1.7 * f + 11 * o, cx * 1.5 * (1 + o * 0.7) + 7, cz * 1.5 * (1 + o * 0.7) + 3 * o);
    amp *= 0.55; f *= 1.95;
  }
  s /= 1.11;
  D lanes = sm(0.28, 0.74, s);
  D edge = sm(IN, IN + 0.35, r) * (1 - sm(OUT * 0.42, OUT, r));
  D heat = pow(IN / r, 1.55);
  D dens = edge * (0.16 + 0.95 * lanes);
  /* the side coming toward us is a little brighter and whiter. Real physics makes it far stronger;
     toned down so both sides can be seen */
  D vel = 0.62 / sqrt(r), dop = 1 + 0.55 * vel * (x / r) * -1.0;
  D g = pow(dop, 3.0);
  D hot = heat * (0.55 + 0.75 * lanes) * g;
  D k = hot > 1 ? 1 : hot;
  D c0[3] = {0.80, 0.30, 0.095}, c1[3] = {1.0, 0.60, 0.29}, c2[3] = {1.0, 0.865, 0.68};
  D I = 2.5 * hot * dens;
  for (int i = 0; i < 3; i++) {
    D c = k < 0.4 ? c0[i] + (c1[i] - c0[i]) * k / 0.4 : c1[i] + (c2[i] - c1[i]) * (k - 0.4) / 0.6;
    rgb[i] = I * c;
  }
  /* looking along the disc, light crosses more of it */
  D depth = 0.30 / (fabs(pz) + 0.10);
  *alpha = 1 - exp(-dens * (1.1 + depth));
}

int main(int c, char **q) {
  int W = atoi(q[1]), H = atoi(q[2]), SS = c > 4 ? atoi(q[4]) : 3;
  float *out = calloc((size_t)W * H * 4, 4);
  D el = 5.6 * M_PI / 180, dist = 30, fov = 30.5; /* fov: how many hole radii the picture is wide */
  V eye = v(0, dist * sin(el), -dist * cos(el));
  V fw = unit(v(-eye.x, -eye.y, -eye.z)), right = unit(cross(v(0, 1, 0), fw)), up = cross(fw, right);
#pragma omp parallel for schedule(dynamic, 4)
  for (int j = 0; j < H; j++)
    for (int i = 0; i < W; i++) {
      D sum[4] = {0};
      for (int k = 0; k < SS * SS; k++) {
        D px = ((i + (k % SS + 0.5) / SS) / W - 0.5) * fov / dist, py = -((j + (k / SS + 0.5) / SS) / H - 0.5) * fov * H / W / dist;
        V d = unit(add(add(fw, right, px), up, py)), p = eye;
        V hv = cross(p, d);
        D h2 = dot(hv, hv), T = 1, col[3] = {0};
        int fell = 0;
        for (int n = 0; n < 6000; n++) {
          D r2 = dot(p, p), r = sqrt(r2);
          if (r < 1.001) { fell = 1; break; }
          if (r > 36 && dot(p, d) > 0) break;
          D dt = 0.028 * r * (r < 4 ? 0.3 : 1);
          if (fabs(p.y) < 0.6 && r < OUT + 1) dt *= 0.6;
          /* RK4 on d2x/dt2 = -3/2 h2 x / r^5 */
#define ACC(P) ({ D R2 = dot(P, P); D K = -1.5 * h2 / (R2 * R2 * sqrt(R2)); v((P).x * K, (P).y * K, (P).z * K); })
          V k1v = ACC(p), p2 = add(p, d, dt / 2), v2 = add(d, k1v, dt / 2), k2v = ACC(p2);
          V p3 = add(p, v2, dt / 2), v3 = add(d, k2v, dt / 2), k3v = ACC(p3);
          V p4 = add(p, v3, dt), v4 = add(d, k3v, dt), k4v = ACC(p4);
          V np = p, nd = d;
          np = add(np, d, dt / 6); np = add(np, v2, dt / 3); np = add(np, v3, dt / 3); np = add(np, v4, dt / 6);
          nd = add(nd, k1v, dt / 6); nd = add(nd, k2v, dt / 3); nd = add(nd, k3v, dt / 3); nd = add(nd, k4v, dt / 6);
          if (p.y * np.y < 0) {
            D t = p.y / (p.y - np.y);
            V m = add(p, add(np, p, -1), t);
            D R = sqrt(m.x * m.x + m.z * m.z);
            if (R > IN && R < OUT) {
              D g[3], a;
              gas(m.x, m.z, unit(d).y, g, &a);
              for (int e = 0; e < 3; e++) col[e] += T * a * g[e];
              T *= 1 - a;
              if (T < 0.004) break;
            }
          }
          p = np; d = nd;
        }
        for (int e = 0; e < 3; e++) sum[e] += col[e];
        sum[3] += fell ? 1 : 1 - T; /* how much this hides the stars behind it */
      }
      for (int e = 0; e < 4; e++) out[((size_t)j * W + i) * 4 + e] = sum[e] / (SS * SS);
    }
  FILE *f = fopen(q[3], "wb");
  fwrite(out, 16, (size_t)W * H, f);
  fclose(f);
  return 0;
}
