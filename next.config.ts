import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  // Blog pages read their Markdown from content/blog when they rebuild on the
  // server (every minute, for live product prices), so ship those files with them.
  outputFileTracingIncludes: {
    '/blog': ['./content/blog/**/*.md'],
    '/blog/[slug]': ['./content/blog/**/*.md'],
  },
}

export default nextConfig
