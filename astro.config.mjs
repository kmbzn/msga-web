import { defineConfig } from 'astro/config';

export default defineConfig({
  site: process.env.GITHUB_PAGES ? 'https://kmbzn.github.io' : undefined,
  base: process.env.GITHUB_PAGES ? '/msga-web' : '/',
  build: { inlineStylesheets: 'always' }
});
