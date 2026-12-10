import { defineConfig } from 'vite';

const apiProxy = {
    changeOrigin: true,
    rewrite: path => path.replace(/^\/game-api/, '')
};
const distanceRaceApi = process.env.MAMDANI_DISTANCE_RACE_API;
const gameApi = {
    ...(distanceRaceApi ? { '/game-api/distance-race/': { ...apiProxy, target: distanceRaceApi } } : {}),
    '/game-api': {
        ...apiProxy,
        target: 'https://api.mamdanirun.com'
    }
};

export default defineConfig({
    base: '',
    server: { proxy: gameApi },
    preview: { proxy: gameApi },
    build: {
        rollupOptions: {
            input: ['index.html', 'transfer-save.html'],
            output: {
                manualChunks(id) {
                    if (id.includes('/three/build/three.module.js')) return 'three';
                }
            }
        }
    }
});
