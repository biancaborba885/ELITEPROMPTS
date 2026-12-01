import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { NextRequest, NextResponse } from 'next/server';
import { extractBearerToken, verifyActiveSession } from '@/lib/auth-server';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);
const MAX_BASE64_LENGTH = 6_000_000; // ~4.5 MB raw image

interface VideoRequestBody {
  mode: 'video';
  idea: string;
  style: string;
  duration: string;
  imageBase64?: string;
  imageMimeType?: string;
}

interface HeadlinesRequestBody {
  mode: 'headlines';
  subject: string;
  goal: string;
}

interface CustomRequestBody {
  mode: 'custom';
  subject: string;
  style: string;
  scene?: string;
  lighting: string;
  format: string;
  details?: string;
}

type GenerateRequestBody =
  | VideoRequestBody
  | HeadlinesRequestBody
  | CustomRequestBody;

export async function POST(req: NextRequest) {
  try {
    const token = extractBearerToken(req.headers.get('authorization'));
    const session = await verifyActiveSession(token);
    if (!session) {
      return NextResponse.json(
        { error: 'Acesso não autorizado. Entre com seu e-mail e senha.' },
        { status: 401 }
      );
    }
    if (session.blocked || !session.authorized) {
      return NextResponse.json(
        { error: 'Acesso exclusivo para assinantes ativos.' },
        { status: 403 }
      );
    }

    if (!process.env.GEMINI_API_KEY) {
      return NextResponse.json(
        {
          error:
            'Chave da API Gemini não configurada no servidor (GEMINI_API_KEY).',
        },
        { status: 500 }
      );
    }

    const body = (await req.json()) as Partial<GenerateRequestBody> | null;
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { error: 'Corpo da requisição inválido.' },
        { status: 400 }
      );
    }

    if (body.mode === 'video') {
      const idea = (typeof body.idea === 'string' ? body.idea : '').trim().slice(0, 2000);
      const style = (typeof body.style === 'string' ? body.style : 'UGC').trim().slice(0, 100);
      const duration = (typeof body.duration === 'string' ? body.duration : '8 segundos').trim().slice(0, 50);

      if (!idea) {
        return NextResponse.json(
          { error: 'Descreva o produto ou objetivo do vídeo.' },
          { status: 400 }
        );
      }

      let validImageBase64: string | undefined;
      let validImageMime: string | undefined;
      if (body.imageBase64 !== undefined) {
        if (
          typeof body.imageBase64 !== 'string' ||
          body.imageBase64.length === 0 ||
          body.imageBase64.length > MAX_BASE64_LENGTH ||
          !/^[A-Za-z0-9+/=]+$/.test(body.imageBase64)
        ) {
          return NextResponse.json(
            { error: 'Imagem de referência inválida ou acima de 4 MB.' },
            { status: 400 }
          );
        }
        const mime = (typeof body.imageMimeType === 'string' ? body.imageMimeType : '').toLowerCase();
        if (!ALLOWED_IMAGE_MIMES.has(mime)) {
          return NextResponse.json(
            { error: 'Formato de imagem não suportado.' },
            { status: 400 }
          );
        }
        validImageBase64 = body.imageBase64;
        validImageMime = mime;
      }

      const promptText = `Você é um diretor criativo especialista em vídeos curtos de alta conversão e geração de vídeo por IA (Veo / Sora / Kling).
Crie UM único prompt detalhado e pronto para copiar em português do Brasil para gerar um vídeo no estilo "${style}", com duração de "${duration}".
Objetivo / descrição do produto: "${idea}".
${
  validImageBase64
    ? 'Analise cuidadosamente a imagem de referência enviada: descreva com precisão as cores, textura, embalagem, proporções, rótulos e material do produto para que a IA preserve 100% da fidelidade visual sem inventar elementos.'
    : 'Estruture a cena mantendo consistência visual rigorosa com qualquer imagem de referência que o criador anexar na ferramenta de vídeo.'
}
Inclua:
1. Direção de câmera e enquadramento (ex.: vertical 9:16, movimento suave de mão ou travelling).
2. Sequência natural de ações ao longo dos ${duration}.
3. Iluminação, textura realista e ritmo autêntico.
4. Instrução explícita para preservar fielmente o produto original sem deformar texto ou embalagem.
Responda APENAS com o texto final do prompt, sem introduções ou saudações.`;

      const contents =
        validImageBase64 && validImageMime
          ? {
              parts: [
                {
                  inlineData: {
                    mimeType: validImageMime,
                    data: validImageBase64,
                  },
                },
                { text: promptText },
              ],
            }
          : promptText;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });

      const text = response.text?.trim();
      if (!text) {
        throw new Error('Resposta vazia do modelo.');
      }

      return NextResponse.json({ text });
    }

    if (body.mode === 'headlines') {
      const subject = (typeof body.subject === 'string' ? body.subject : '').trim().slice(0, 300);
      const goal = (typeof body.goal === 'string' ? body.goal : 'Despertar curiosidade').trim().slice(0, 120);
      if (!subject) {
        return NextResponse.json(
          { error: 'Informe o produto ou assunto.' },
          { status: 400 }
        );
      }

      const promptText = `Você é um copywriter sênior especializado em ganchos visuais (hooks) e headlines para Reels, TikTok e anúncios no Brasil.
Produto ou assunto: "${subject}".
Objetivo principal: "${goal}".
Crie exatamente 6 headlines numeradas (1 a 6), curtas, naturais, diretas e persuasivas em português do Brasil, sem clichês exagerados nem promessas irreais.
Responda apenas com a lista numerada (1. ... até 6. ...).`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: promptText,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });

      const text = response.text?.trim();
      if (!text) {
        throw new Error('Resposta vazia do modelo.');
      }

      return NextResponse.json({ text: `Objetivo: ${goal}\n\n${text}` });
    }

    if (body.mode === 'custom') {
      const subject = (typeof body.subject === 'string' ? body.subject : '').trim().slice(0, 300);
      const style = (typeof body.style === 'string' ? body.style : 'Fotorrealista').trim().slice(0, 100);
      const scene = (typeof body.scene === 'string' ? body.scene : '').trim().slice(0, 300);
      const lighting = (typeof body.lighting === 'string' ? body.lighting : 'Luz natural suave').trim().slice(0, 100);
      const format = (typeof body.format === 'string' ? body.format : 'Vertical 9:16').trim().slice(0, 100);
      const details = (typeof body.details === 'string' ? body.details : '').trim().slice(0, 2000);

      if (!subject) {
        return NextResponse.json(
          { error: 'Descreva o que deseja criar.' },
          { status: 400 }
        );
      }

      const promptText = `Você é um engenheiro de prompts fotográficos e diretor de arte editorial.
Crie um prompt profissional, rico e pronto para copiar em português do Brasil com as seguintes especificações:
- Assunto principal: ${subject}
- Estilo visual: ${style}
- Cenário: ${scene || 'ambiente harmonioso e coerente com a estética editorial'}
- Iluminação: ${lighting}
- Formato / proporção: ${format}
- Detalhes adicionais: ${details || 'composição equilibrada, textura realista de pele e materiais, nitidez de lente prime'}

Inclua instrução clara para preservar fielmente a identidade e as características caso o criador utilize uma foto de referência.
Responda APENAS com o prompt final pronto para copiar.`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: promptText,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });

      const text = response.text?.trim();
      if (!text) {
        throw new Error('Resposta vazia do modelo.');
      }

      return NextResponse.json({ text });
    }

    return NextResponse.json(
      { error: 'Modo de geração inválido.' },
      { status: 400 }
    );
  } catch (error) {
    console.error('Erro na rota /api/gemini/generate:', error);
    return NextResponse.json(
      { error: 'Falha ao gerar conteúdo com a IA.' },
      { status: 500 }
    );
  }
}
