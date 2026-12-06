/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  typescript: { ignoreBuildErrors: true },
  eslint: { ignoreDuringBuilds: true },
  env: {
    NEXT_PUBLIC_PI_SANDBOX: process.env.NEXT_PUBLIC_PI_SANDBOX || 'true',
  },
  async headers() {
    return [
      {
        source: '/pi-app-validation.txt',
        headers: [
          {
            key: 'Cache-Control',
            value: 'no-cache',
          },
          {
            key: 'Content-Type',
            value: 'text/plain',
          },
        ],
      },
      {
        source: '/downloads/:path*',
        headers: [
          {
            key: 'Access-Control-Allow-Origin',
            value: '*',
          },
          {
            key: 'Content-Disposition',
            value: 'attachment',
          },
          {
            key: 'Cache-Control',
            value: 'no-cache',
          },
        ],
      },
      {
        source: '/',
        headers: [
          {
            key: 'Cache-Control',
            value: 'no-cache, no-store, must-revalidate',
          },
        ],
      },
      {
        source: '/:path*',
        headers: [
          {
            key: 'Content-Security-Policy',
            value:
              "frame-ancestors 'self' https://*.pinet.com https://*.minepi.com https://goyewebbusinessh3792.pinet.com https://*.pi.app https://*.pi-browser.app https://app-studio.minepi.com https://appstudio.minepi.com https://*.piappengine.com https://*.vercel.app https://*.google.com https://*.googleusercontent.com https://*.usercontent.goog https://*.run.app https:; frame-src 'self' https://*.minepi.com https://*.pinet.com https://*.pi.app https://*.pi-browser.app https://*.socialchain.app https://*.piappengine.com; script-src 'self' 'unsafe-inline' 'unsafe-eval' https://sdk.minepi.com https://*.minepi.com https://*.pinet.com https://*.google.com https://*.gstatic.com; connect-src 'self' https://sdk.minepi.com https://api.testnet.minepi.com https://goye-web3-business-hub.vercel.app https://*.vercel.app https://backend.appstudio-u7cm9zhmha0ruwv8.piappengine.com https://api.minepi.com https://socialchain.app https://*.minepi.com https://*.pinet.com https://*.pi.app https://*.pi-browser.app https://*.run.app wss: ws:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data: https:;",
          },
        ],
      },
    ];
  },
};

module.exports = nextConfig;
