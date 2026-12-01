import { NextRequest, NextResponse } from 'next/server';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const EXT_TO_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.ogv': 'video/ogg',
};

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ filename: string }> }
) {
  try {
    const { filename } = await context.params;
    if (
      !filename ||
      filename.includes('..') ||
      !/^[a-zA-Z0-9_.\-]+$/.test(filename)
    ) {
      return NextResponse.json({ error: 'Arquivo inválido.' }, { status: 400 });
    }

    const uploadDir = path.resolve(process.cwd(), 'uploads');
    const filePath = path.resolve(uploadDir, filename);
    if (!filePath.startsWith(uploadDir + path.sep)) {
      return NextResponse.json({ error: 'Arquivo inválido.' }, { status: 400 });
    }

    const fileStats = await stat(filePath).catch(() => null);
    if (!fileStats || !fileStats.isFile()) {
      return NextResponse.json(
        { error: 'Mídia não encontrada.' },
        { status: 404 }
      );
    }

    const ext = path.extname(filename).toLowerCase();
    const contentType = EXT_TO_MIME[ext];
    if (!contentType) {
      return NextResponse.json(
        { error: 'Tipo de mídia não suportado.' },
        { status: 400 }
      );
    }

    const fileBuffer = await readFile(filePath);
    const total = fileBuffer.length;

    const rangeHeader = req.headers.get('range');
    if (rangeHeader && total > 0) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
      if (match && (match[1] !== '' || match[2] !== '')) {
        const start = match[1] ? Number.parseInt(match[1], 10) : 0;
        const end = match[2]
          ? Math.min(Number.parseInt(match[2], 10), total - 1)
          : total - 1;
        if (
          !Number.isNaN(start) &&
          !Number.isNaN(end) &&
          start >= 0 &&
          start <= end &&
          start < total
        ) {
          const chunk = fileBuffer.subarray(start, end + 1);
          return new NextResponse(chunk, {
            status: 206,
            headers: {
              'Content-Type': contentType,
              'Content-Range': `bytes ${start}-${end}/${total}`,
              'Accept-Ranges': 'bytes',
              'Content-Length': String(chunk.length),
              'X-Content-Type-Options': 'nosniff',
              'Cache-Control': 'public, max-age=31536000, immutable',
            },
          });
        }
        return new NextResponse(null, {
          status: 416,
          headers: {
            'Content-Range': `bytes */${total}`,
            'X-Content-Type-Options': 'nosniff',
          },
        });
      }
    }

    return new NextResponse(fileBuffer, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Length': String(total),
        'Accept-Ranges': 'bytes',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    });
  } catch (error) {
    console.error('Erro ao servir mídia:', error);
    return NextResponse.json(
      { error: 'Erro ao carregar mídia.' },
      { status: 500 }
    );
  }
}
