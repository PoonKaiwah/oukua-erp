import { NextRequest, NextResponse } from "next/server";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

const ALLOWED_MIME: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "application/pdf": "pdf",
};

const MAX_BYTES = 10 * 1024 * 1024; // 10MB (supports FNSKU PDF & product images)

export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();
    const file = formData.get("file");

    if (!file || !(file instanceof File)) {
      return NextResponse.json(
        { error: "未检测到上传的文件" },
        { status: 400 }
      );
    }

    if (file.size > MAX_BYTES) {
      return NextResponse.json(
        { error: "文件大小不能超过 10MB" },
        { status: 400 }
      );
    }

    const extFromMime = ALLOWED_MIME[file.type.toLowerCase()];
    const extFromName = path
      .extname(file.name || "")
      .replace(".", "")
      .toLowerCase();
    const ext =
      extFromMime ||
      (["png", "jpg", "jpeg", "webp", "gif", "pdf"].includes(extFromName)
        ? extFromName === "jpeg"
          ? "jpg"
          : extFromName
        : null);

    if (!ext) {
      return NextResponse.json(
        { error: "仅支持 PNG、JPG、WEBP、GIF 图片或 PDF 条码文件" },
        { status: 400 }
      );
    }

    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);

    const uploadsDir = path.join(process.cwd(), "public", "uploads");
    await mkdir(uploadsDir, { recursive: true });

    const prefix = ext === "pdf" ? "fnsku" : "ref";
    const filename = `${prefix}-${Date.now()}-${crypto
      .randomBytes(4)
      .toString("hex")}.${ext}`;
    const fullPath = path.join(uploadsDir, filename);
    await writeFile(fullPath, buffer);

    // Serve via /api/uploads/[filename] so both next dev and next start serve newly uploaded files reliably
    return NextResponse.json({
      url: `/api/uploads/${filename}`,
      publicPath: `/uploads/${filename}`,
      filename,
    });
  } catch (error) {
    console.error("POST /api/upload error:", error);
    return NextResponse.json({ error: "保存图片失败" }, { status: 500 });
  }
}
