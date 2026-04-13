/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    remotePatterns: [
      // S3 / MinIO thumbnails and frames
      { protocol: 'https', hostname: '*.s3.amazonaws.com' },
      { protocol: 'https', hostname: '*.s3.*.amazonaws.com' },
      { protocol: 'http',  hostname: 'localhost' },
      { protocol: 'http',  hostname: 'minio' },
      { protocol: 'http',  hostname: '**' },
    ],
  },
  // Allow Konva canvas operations
  webpack: (config) => {
    config.externals = [...(config.externals ?? []), { canvas: 'canvas' }]
    return config
  },
}

module.exports = nextConfig
