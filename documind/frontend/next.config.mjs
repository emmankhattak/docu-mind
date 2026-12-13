// NEXT_PUBLIC_API_URL is baked into the site when it is built. On Vercel, stop
// the build if it is missing or points at this computer, so a deployed site can
// never quietly try to reach http://localhost:8000 in visitors' browsers.
if (process.env.VERCEL) {
  const api = process.env.NEXT_PUBLIC_API_URL || "";
  if (!/^https:\/\//.test(api) || /localhost|127\.0\.0\.1/.test(api)) {
    throw new Error(
      "NEXT_PUBLIC_API_URL must be the public https address of the DocuMind API " +
        "(for example https://documind-api.onrender.com). Set it in the Vercel project's " +
        "Settings > Environment Variables, then redeploy.",
    );
  }
}

/** @type {import('next').NextConfig} */
const nextConfig = {};

export default nextConfig;
