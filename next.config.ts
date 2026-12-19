import type { NextConfig } from 'next'
import { IMAGE_REMOTE_PATTERNS } from './data/artwork/hosts'

const nextConfig: NextConfig = {
  typescript: { ignoreBuildErrors: true },
  images: {
    remotePatterns: IMAGE_REMOTE_PATTERNS,
  },
}

export default nextConfig
