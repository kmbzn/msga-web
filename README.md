# MSGA Website

Astro와 Lenis로 제작한 정적 웹사이트입니다.

## 로컬 실행

```bash
npm install
npm run dev
```

프로덕션 빌드는 `npm run build`로 확인할 수 있습니다.

## GitHub Pages 배포

`main` 브랜치에 푸시하면 `.github/workflows/deploy.yml`이 사이트를 빌드하고 GitHub Pages에 배포합니다. 저장소 설정의 **Settings → Pages → Build and deployment**에서 Source를 **GitHub Actions**로 선택하세요.

배포 환경에서는 `GITHUB_PAGES=true`로 빌드되어 `/msga-web/` base path를 사용합니다. 주소는 `https://kmbzn.github.io/msga-web/`입니다.

이미지는 `src/assets/`에 넣고 컴포넌트에서 import합니다. 빌드할 때 WebP로 변환되고 크기가 조정됩니다.

상단바의 유리 효과는 [liquidglass](https://github.com/ybouane/liquidglass)를 사용하며 `src/scripts/liquid-header.ts`에서 설정합니다. 이 패키지의 postinstall 스크립트가 설치를 실패시키기 때문에 `.npmrc`에서 설치 스크립트를 껐습니다.
