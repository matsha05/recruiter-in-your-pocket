import { cadenceEnabled } from '@/lib/launch/flags';
import type { MetadataRoute } from 'next'

export default function manifest(): MetadataRoute.Manifest {
    const directory = cadenceEnabled ? '/brand/cadence' : '/brand';
    return {
        name: 'Recruiter in Your Pocket',
        short_name: 'RIYP',
        description: 'See what a recruiter sees in your resume, line by line.',
        start_url: '/',
        display: 'standalone',
        background_color: cadenceEnabled ? '#fafbf7' : '#f4f4f1',
        theme_color: cadenceEnabled ? '#102c26' : '#111513',
        icons: [
            { src: cadenceEnabled ? '/brand/cadence/icon.svg' : '/icon.svg', sizes: 'any', type: 'image/svg+xml' },
            { src: `${directory}/icon-192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: `${directory}/icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: `${directory}/icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
    }
}
