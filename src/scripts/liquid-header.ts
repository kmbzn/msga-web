import { LiquidGlass } from '@ybouane/liquidglass';
import { toCanvas } from 'html-to-image';

// 라이브러리는 페이지 전체를 캡처하는 방식이라 긴 페이지에서는 무겁다.
// 그래서 상단바만 root로 쓰고, 뒤에 지나가는 섹션을 작은 캔버스에 직접 그려 유리에 비춘다.
const PAD = 24;

type Snapshot = { canvas: HTMLCanvasElement; pending: number };

/** 아직 끝나지 않은 등장 애니메이션 수. 이 값이 줄면 섹션을 다시 캡처한다. */
const pendingAnimations = (el: Element) => el.getAnimations({ subtree: true }).length;

const idle = () => new Promise<void>((resolve) => {
  if ('requestIdleCallback' in window) requestIdleCallback(() => resolve(), { timeout: 300 });
  else setTimeout(resolve, 50);
});

/** 페이지가 이미 내려받은 글꼴 조각만 골라 캡처에 넣는다. */
const fontFiles = new Map<string, Promise<string>>();
let fontRules: Promise<CSSFontFaceRule[]> | undefined;

async function readFontRules() {
  const rules: CSSFontFaceRule[] = [];
  const collect = (sheet: CSSStyleSheet) => {
    for (const rule of sheet.cssRules) if (rule instanceof CSSFontFaceRule) rules.push(rule);
  };
  for (const sheet of document.styleSheets) if (!sheet.href) collect(sheet);
  const link = document.querySelector<HTMLLinkElement>('link[data-font]');
  if (link) {
    const css = await (await fetch(link.href)).text();
    // 상대 경로는 글꼴 CSS의 위치를 기준으로 풀어 준다.
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css.replace(/url\(([^)]+)\)/g, (_, url) => `url("${new URL(url.replace(/['"]/g, ''), link.href)}")`));
    collect(sheet);
  }
  return rules;
}

function coversText(range: string, codes: Set<number>) {
  if (!range) return true;
  return range.split(',').some((part) => {
    const [from, to = from] = part.trim().replace(/^U\+/i, '').split('-').map((hex) => parseInt(hex, 16));
    for (const code of codes) if (code >= from && code <= to) return true;
    return false;
  });
}

async function fontCSS(section: HTMLElement) {
  const codes = new Set(Array.from(section.textContent ?? '', (char) => char.codePointAt(0)!));
  const hasOutline = section.querySelector('.outline') !== null;
  const rules = await (fontRules ??= readFontRules());
  const css = await Promise.all(rules.map(async (rule) => {
    const isOutline = rule.style.getPropertyValue('font-family').includes('Outline');
    if (isOutline ? !hasOutline : !coversText(rule.style.getPropertyValue('unicode-range'), codes)) return '';
    const url = rule.cssText.match(/url\("([^"]+)"\)/)?.[1];
    if (!url) return '';
    if (!fontFiles.has(url)) {
      fontFiles.set(url, fetch(url).then((res) => res.blob()).then((blob) => new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      })));
    }
    return rule.cssText.replace(url, await fontFiles.get(url)!);
  }));
  return css.join('\n');
}

/** object-fit: cover, object-position을 반영해 포스터를 그린다. */
function drawCover(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number) {
  if (!img.complete || !img.naturalWidth) return;
  const [px, py] = getComputedStyle(img).objectPosition.split(' ').map((value) => parseFloat(value) / 100);
  const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
  const dw = img.naturalWidth * scale;
  const dh = img.naturalHeight * scale;
  ctx.drawImage(img, x + (w - dw) * px, y + (h - dh) * py, dw, dh);
}

export async function startLiquidHeader() {
  const header = document.querySelector<HTMLElement>('.site-header')!;
  const nav = header.querySelector('nav')!;
  const logo = header.querySelector<HTMLElement>('.brand')!;
  const poster = document.querySelector<HTMLImageElement>('.promo img')!;
  const sections = [...document.querySelectorAll<HTMLElement>('main > section, body > footer')];
  const snapshots = new Map<HTMLElement, Snapshot>();

  const backdrop = document.createElement('canvas');
  backdrop.className = 'header-backdrop';
  backdrop.setAttribute('aria-hidden', 'true');
  const ctx = backdrop.getContext('2d', { willReadFrequently: true })!;
  header.prepend(backdrop);

  let glass: LiquidGlass;
  try {
    glass = new LiquidGlass({
      root: header,
      glassElements: [nav],
      defaults: {
        cornerRadius: 33, zRadius: 20, blurAmount: 0.18, refraction: 1, chromAberration: 0.06,
        edgeHighlight: 0.5, specular: 0.25, saturation: 0.15, brightness: 0, shadowOpacity: 0.16, shadowSpread: 9, shadowOffsetY: 3,
      },
    });
    // 기본 동작은 글꼴 조각 90여 개를 모두 내려받는다. 여기서는 필요 없으므로 건너뛰고 시작한다.
    glass.capture.prefetchFontEmbedCSS = async () => {};
    await glass['_start']();
  } catch (error) {
    // WebGL을 쓸 수 없으면 CSS 반투명 상단바를 그대로 둔다.
    backdrop.remove();
    console.warn(error);
    return;
  }

  let dirty = true;
  let width = 0;
  const resize = () => {
    backdrop.width = header.offsetWidth + PAD * 2;
    backdrop.height = header.offsetHeight + PAD * 2;
    if (width !== window.innerWidth) snapshots.clear();
    width = window.innerWidth;
    dirty = true;
  };
  window.addEventListener('resize', resize);
  resize();

  const draw = () => {
    const box = header.getBoundingClientRect();
    const left = box.left - PAD;
    const top = box.top - PAD;
    for (const section of sections) {
      const rect = section.getBoundingClientRect();
      if (rect.bottom < top || rect.top > top + backdrop.height) continue;
      const y = rect.top - top;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, y, backdrop.width, rect.height);
      ctx.clip();
      const color = getComputedStyle(section).backgroundColor;
      ctx.fillStyle = color === 'rgba(0, 0, 0, 0)' ? getComputedStyle(document.body).backgroundColor : color;
      ctx.fillRect(0, y, backdrop.width, rect.height);
      if (section.contains(poster)) {
        const image = poster.getBoundingClientRect();
        drawCover(ctx, poster, image.left - left, image.top - top, image.width, image.height);
      }
      const snapshot = snapshots.get(section);
      if (snapshot) ctx.drawImage(snapshot.canvas, rect.left - left, y, rect.width, rect.height);
      ctx.restore();
    }
    glass.markChanged(backdrop);

    // 로고 뒤가 어두우면 흰색, 밝으면 검은색으로 바꾼다.
    const mark = logo.getBoundingClientRect();
    const { data } = ctx.getImageData(mark.left - left, mark.top - top, Math.max(1, mark.width), Math.max(1, mark.height));
    let sum = 0;
    let count = 0;
    for (let i = 0; i < data.length; i += 64, count++) sum += data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
    const light = sum / count;
    // 경계에서 깜빡이지 않도록 전환 기준에 여유를 둔다.
    header.classList.toggle('on-dark', light < (header.classList.contains('on-dark') ? 150 : 125));
  };

  let capturing = false;
  const capture = async () => {
    if (capturing) return;
    const target = sections.find((section) => {
      const rect = section.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > window.innerHeight * 0.7) return false;
      const snapshot = snapshots.get(section);
      return !snapshot || pendingAnimations(section) < snapshot.pending;
    });
    if (!target) return;
    capturing = true;
    try {
      await idle();
      const pending = pendingAnimations(target);
      const captureWidth = width;
      const canvas = await toCanvas(target, {
        pixelRatio: 1,
        width: target.offsetWidth,
        height: target.offsetHeight,
        fontEmbedCSS: await fontCSS(target),
        filter: (node) => node.nodeName !== 'PICTURE',
        style: target.contains(poster) ? { background: 'transparent' } : undefined,
      });
      if (captureWidth === width) snapshots.set(target, { canvas, pending });
      dirty = true;
    } catch (error) {
      // 캡처에 실패한 섹션은 배경색만 비춘다.
      const blank = document.createElement('canvas');
      snapshots.set(target, { canvas: blank, pending: 0 });
      console.warn(error);
    } finally {
      capturing = false;
    }
  };
  setInterval(capture, 250);

  let lastScroll = -1;
  const frame = () => {
    if (dirty || lastScroll !== window.scrollY) {
      dirty = false;
      lastScroll = window.scrollY;
      draw();
    }
    requestAnimationFrame(frame);
  };
  draw();
  header.classList.add('is-glass');
  frame();
}
