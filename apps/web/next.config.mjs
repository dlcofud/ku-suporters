import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));

const dev = process.env.NODE_ENV !== "production";

/**
 * 보안 헤더: 다른 사이트가 우리 화면을 몰래 띄우거나(클릭재킹), 외부 스크립트를 끼워 넣거나,
 * 카메라·마이크를 함부로 쓰지 못하게 한다.
 */
const CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob: https://*.supabase.co",
  "connect-src 'self' https://*.supabase.co",
  "worker-src 'self' blob:",
  "frame-src 'none'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https://www.instagram.com https://api.instagram.com https://www.facebook.com",
  ...(process.env.VERCEL ? ["upgrade-insecure-requests"] : []),
].join("; ");

const SECURITY_HEADERS = [
  { key: "Content-Security-Policy", value: CSP },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // 카메라·마이크는 촬영 모드에서 우리 사이트만
  { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(), payment=(), usb=()" },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  // 브라우저용 소스맵을 만들지 않는다 (원래 코드 구조가 그대로 보이지 않게)
  productionBrowserSourceMaps: false,
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
  transpilePackages: ["@supportlab/core"],
  // ffmpeg-static은 바이너리 경로를 돌려주는 패키지라 번들하지 않고 그대로 둔다
  serverExternalPackages: ["ffmpeg-static", "tesseract.js", "tesseract.js-core"],
  // 모노레포 루트 기준으로 파일을 추적하고, 영상 편집에 필요한 바이너리·글꼴을 서버 함수에 포함한다
  outputFileTracingRoot: join(here, "../.."),
  outputFileTracingIncludes: {
    "/studio": ["../../node_modules/ffmpeg-static/ffmpeg", "./assets/fonts/**"],
    // 팀 수집 시트 (저장소 루트 data/)
    "/": ["../../data/curated.csv"],
    // 공고 이미지 글자 읽기 (tesseract 엔진·한국어/영어 학습 데이터)
    "/notice": ["../../node_modules/tesseract.js/**", "../../node_modules/tesseract.js-core/**", "../../node_modules/@tesseract.js-data/kor/4.0.0_best_int/**", "../../node_modules/@tesseract.js-data/eng/4.0.0_best_int/**"],
    "/trends": ["../../data/curated.csv"],
    "/reviews": ["../../data/curated.csv"],
    "/upload": ["../../data/curated.csv"],
    "/api/sheet/download": ["../../data/curated.csv", "../../data/수집시트.xlsx"],
  },
  // core 패키지는 TypeScript 소스에서 "./x.js" 형태로 import 하므로 .ts 파일로 연결해 준다
  webpack: (config) => {
    config.resolve.extensionAlias = { ".js": [".ts", ".tsx", ".js"] };
    return config;
  },
  // 로컬(메모리 저장소)에서만 영상을 서버 액션으로 받는다. 배포에서는 저장소로 바로 올라간다
  experimental: { serverActions: { bodySizeLimit: dev || !process.env.VERCEL ? "200mb" : "5mb" } },
};
export default nextConfig;
