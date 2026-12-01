import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { extractBearerToken, verifyActiveSession } from '@/lib/auth-server';
import { uploadMediaToSupabaseStorage } from '@/lib/supabase-server';

const MAX_FILE_BYTES = 25 * 1024 * 1024; // 25 MB

const ALLOWED_MIME_EXT: Record<string, { ext: string; kind: 'image' | 'video' }> = {
  'image/jpeg': { ext: 'jpg', kind: 'image' },
  'image/jpg': { ext: 'jpg', kind: 'image' },
  'image/png': { ext: 'png', kind: 'image' },
  'image/webp': { ext: 'webp', kind: 'image' },
  'image/gif': { ext: 'gif', kind: 'image' },
  'video/mp4': { ext: 'mp4', kind: 'video' },
  'video/webm': { ext: 'webm', kind: 'video' },
  'video/quicktime': { ext: 'mov', kind: 'video' },
  'video/ogg': { ext: 'ogv', kind: 'video' },
};

export async function POST(req: NextRequest) {
  try {
    const token = extractBearerToken(req.headers.get('authorization'));
    const session = await verifyActiveSession(token);
    if (!session || !session.isAdmin) {
      return NextResponse.json(
        { error: 'Apenas administradores podem enviar mídias.' },
        { status: 403 }
      );
    }

    const formData = await req.formData();
    const file = formData.get('file');
    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: 'Nenhum arquivo de foto ou vídeo foi enviado.' },
        { status: 400 }
      );
    }

    if (file.size === 0 || file.size > MAX_FILE_BYTES) {
      return NextResponse.json(
        { error: 'O arquivo deve ter entre 1 byte e 25 MB.' },
        { status: 400 }
      );
    }

    const EXT_FALLBACK: Record<string, { ext: string; kind: 'image' | 'video' }> = {
      '.jpg': { ext: 'jpg', kind: 'image' },
      '.jpeg': { ext: 'jpg', kind: 'image' },
      '.png': { ext: 'png', kind: 'image' },
      '.webp': { ext: 'webp', kind: 'image' },
      '.gif': { ext: 'gif', kind: 'image' },
      '.mp4': { ext: 'mp4', kind: 'video' },
      '.webm': { ext: 'webm', kind: 'video' },
      '.mov': { ext: 'mov', kind: 'video' },
      '.ogv': { ext: 'ogv', kind: 'video' },
    };

    const mime = file.type.toLowerCase();
    const fileExt = path.extname(file.name).toLowerCase();
    const spec =
      ALLOWED_MIME_EXT[mime] || (!mime ? EXT_FALLBACK[fileExt] : undefined);
    if (!spec) {
      return NextResponse.json(
        {
          error:
            'Formato não suportado. Use JPG, PNG, WebP, GIF, MP4, WebM ou MOV.',
        },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const hasValidSignature = (() => {
      if (buffer.length < 12) return false;
      const isJpg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
      const isPng =
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47;
      const isGif =
        buffer.subarray(0, 4).toString('ascii') === 'GIF8';
      const isWebp =
        buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buffer.subarray(8, 12).toString('ascii') === 'WEBP';
      const isIsoBmff =
        buffer.subarray(4, 8).toString('ascii') === 'ftyp';
      const isWebm =
        buffer[0] === 0x1a &&
        buffer[1] === 0x45 &&
        buffer[2] === 0xdf &&
        buffer[3] === 0xa3;
      const isOgg =
        buffer.subarray(0, 4).toString('ascii') === 'OggS';

      if (spec.kind === 'image') {
        return isJpg || isPng || isGif || isWebp;
      }
      return isIsoBmff || isWebm || isOgg;
    })();

    if (!hasValidSignature) {
      return NextResponse.json(
        {
          error:
            'O conteúdo do arquivo não corresponde a uma imagem ou vídeo válido.',
        },
        { status: 400 }
      );
    }

    const safeName = `media_${Date.now()}_${crypto.randomUUID().slice(0, 8)}.${spec.ext}`;

    const supabaseMediaUrl = await uploadMediaToSupabaseStorage(
      safeName,
      buffer,
      mime || (spec.kind === 'video' ? 'video/mp4' : 'image/jpeg')
    );

    if (supabaseMediaUrl) {
      return NextResponse.json({
        url: supabaseMediaUrl,
        mediaType: spec.kind,
        storage: 'supabase',
      });
    }

    const uploadDir = path.resolve(process.cwd(), 'uploads');
    await mkdir(uploadDir, { recursive: true });

    const targetPath = path.resolve(uploadDir, safeName);
    if (!targetPath.startsWith(uploadDir + path.sep)) {
      return NextResponse.json(
        { error: 'Caminho de arquivo inválido.' },
        { status: 400 }
      );
    }
    await writeFile(targetPath, buffer);

    return NextResponse.json({
      url: `/api/media/${safeName}`,
      mediaType: spec.kind,
      storage: 'local',
    });
  } catch (error) {
    console.error('Erro no upload de mídia:', error);
    return NextResponse.json(
      { error: 'Falha ao salvar a foto ou vídeo enviado.' },
      { status: 500 }
    );
  }
}
