import { limitResponse, LIMITS } from "@/lib/ratelimit";
import { apply } from "@supportlab/core";
import { readFormFile, FormReadError } from "@supportlab/core/apply/node";
import { currentUser, currentActivity } from "@/lib/session";
import { ensureApplication, publicApp, saveApp } from "@/lib/apply";
import { fetchFormPage, NoticeFetchError } from "@/lib/fetchNotice";
import { readImagesText, type OcrImage } from "@/lib/ocr";

export const maxDuration = 60;
const IMG_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

/**
 * 지원서 양식 올리기 (multipart): file(.docx/.hwpx/.txt) · text(문항 붙여넣기)
 *   · url(구글폼처럼 로그인 없이 열리는 지원 페이지) · images(지원 페이지 화면 캡처, 최대 4장)
 * 서술형 문항은 지원서에 합치고, 직접 채울 항목은 따로 보관한다. 파일은 저장하지 않는다.
 */
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "로그인이 필요해요" }, { status: 401 });
  const limited = limitResponse(`ocr:${user.id}`, LIMITS.ocrPerUserMin, 60_000);
  if (limited) return limited;
  const act = await currentActivity(user.id);
  if (!act) return Response.json({ error: "먼저 공고를 분석해 주세요" }, { status: 400 });
  const fd = await req.formData().catch(() => null);
  if (!fd) return Response.json({ error: "파일을 받지 못했어요" }, { status: 400 });
  const file = fd.get("file");
  const text = String(fd.get("text") ?? "").trim();
  const url = String(fd.get("url") ?? "").trim();
  const images = fd.getAll("images").filter((f): f is File => f instanceof File && f.size > 0 && IMG_TYPES.has(f.type)).slice(0, 4);
  let parsed: apply.FormParse;
  let name: string | undefined;
  let countHint: apply.CountMode | undefined;
  try {
    if (url) {
      const r = await fetchFormPage(url);
      parsed = r.parsed;
      countHint = r.countHint;
      name = parsed.title ?? new URL(r.finalUrl).hostname;
    } else if (images.length) {
      if (images.some((f) => f.size > 8 * 1024 * 1024)) return Response.json({ error: "캡처 한 장은 8MB까지 올릴 수 있어요" }, { status: 400 });
      const imgs: OcrImage[] = await Promise.all(images.map(async (f) => ({ data: Buffer.from(await f.arrayBuffer()), mediaType: f.type as OcrImage["mediaType"] })));
      const ocr = await readImagesText(imgs);
      const all = ocr.texts.join("\n");
      if (all.replace(/\s/g, "").length < 10) return Response.json({ error: "캡처에서 글자를 읽지 못했어요. 문항이 잘 보이게 다시 캡처하거나 글로 붙여넣어 주세요." }, { status: 422 });
      parsed = apply.parseFormText(all);
      countHint = apply.detectCountMode(all);
      name = `화면 캡처 ${images.length}장`;
    } else if (file instanceof File && file.size > 0) {
      name = file.name;
      parsed = readFormFile(file.name, Buffer.from(await file.arrayBuffer()));
    } else if (text) {
      parsed = apply.parseFormText(text);
      countHint = apply.detectCountMode(text);
    } else {
      return Response.json({ error: "양식 파일을 고르거나 문항을 붙여넣어 주세요" }, { status: 400 });
    }
  } catch (e) {
    if (e instanceof NoticeFetchError) return Response.json({ error: `${e.message.replace(/본문을 붙여 넣어 주세요/, "화면을 캡처해서 올리거나 문항을 붙여넣어 주세요")}` }, { status: 400 });
    return Response.json({ error: e instanceof FormReadError ? e.message : "양식을 읽지 못했어요" }, { status: 400 });
  }
  if (!parsed.questions.length && !parsed.fields.length) {
    return Response.json({ error: "양식에서 문항을 찾지 못했어요. 문항을 글로 붙여넣어 주세요." }, { status: 422 });
  }
  const app = ensureApplication(act);
  const r = apply.importForm(app, parsed, name);
  // 사이트가 글자 수 세는 방식을 적어 뒀으면 그대로 맞춘다 (사용자가 이미 고른 건 두고)
  const modeSet = !r.app.countMode && countHint && countHint !== "chars";
  if (modeSet) r.app.countMode = countHint;
  await saveApp(act, r.app);
  return Response.json({ app: publicApp(r.app), added: r.added, merged: r.merged, fields: parsed.fields.length, countMode: modeSet ? countHint : undefined });
}
