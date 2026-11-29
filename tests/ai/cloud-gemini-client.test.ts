import { beforeEach, expect, it, vi } from 'vitest'
import { AIError, AIErrorCode, InferenceMode } from 'firebase/ai'
import { cloudGeminiClient } from '../../src/ai/cloud-gemini-client'
import { evaluationPrompt, questionPrompt } from '../../src/ai/prompts'
import { deepDivePrompt, documentEvidence } from '../../src/ai/deep-dive'
import { makeCitation } from '../../src/extraction/metadata-parser'
const sdk = vi.hoisted(() => ({ check: vi.fn(), model: vi.fn(), generate: vi.fn() }))
vi.mock('../../src/firebase/config', () => ({ firebaseApp: () => ({}) }))
vi.mock('../../src/firebase/app-check', () => ({ verifyAppCheck: sdk.check }))
vi.mock('firebase/ai', async original => ({
  ...(await original<typeof import('firebase/ai')>()),
  getAI: vi.fn(),
  GoogleAIBackend: class {},
  getGenerativeModel: sdk.model,
}))
beforeEach(() => vi.resetAllMocks())
it('transmits the complete PDF as document input with validated page references', async () => {
  const pdf = { pageCount: 20, data: btoa('%PDF-original-content') }
  const req = deepDivePrompt(
    'What are the implications?',
    'Paper',
    documentEvidence([], 'doc', pdf),
    pdf,
  )
  sdk.model.mockReturnValue({ generateContent: sdk.generate })
  sdk.generate.mockResolvedValue({
    response: {
      text: () =>
        JSON.stringify({
          status: 'sufficient',
          message: '',
          insights: [
            {
              heading: 'Implications',
              claims: [{ text: 'A source-grounded implication.', sources: [20] }],
            },
          ],
        }),
    },
  })
  await cloudGeminiClient.generate(req, 'gemini-3.5-flash-lite')
  const wireSchema = JSON.stringify(sdk.model.mock.calls[0][1].inCloudParams.generationConfig.responseJsonSchema)
  for (const bound of [
    'maxItems',
    'minItems',
    'maxLength',
    'minLength',
    'minimum',
    'maximum',
    'exclusiveMinimum',
  ]) {
    expect(wireSchema).not.toContain('"' + bound + '"')
  }
  expect(wireSchema).toContain('"required"')
  expect(wireSchema).toContain('"enum"')
  expect(wireSchema).toContain('"integer"')
  expect(sdk.generate).toHaveBeenCalledWith(
    [
      req.text,
      req.document!.label,
      { type: 'inlineData', inlineData: { mimeType: 'application/pdf', data: pdf.data } },
    ],
    { timeout: 30_000 },
  )
  await expect(
    cloudGeminiClient.generate({ ...req, task: 'question' }, 'gemini-3.5-flash-lite'),
  ).rejects.toThrow('only supported')
  expect(sdk.generate).toHaveBeenCalledOnce()
})

it('rejects invalid citations and excessive insight counts after generation with a compact schema', async () => {
  const pdf = { pageCount: 20, data: btoa('%PDF-original-content') }
  const req = deepDivePrompt('Topic', 'Paper', documentEvidence([], 'doc', pdf), pdf)
  sdk.model.mockReturnValue({ generateContent: sdk.generate })
  const insight = { heading: 'Finding', claims: [{ text: 'A claim.', sources: [21] }] }
  sdk.generate.mockResolvedValueOnce({
    response: {
      text: () =>
        JSON.stringify({
          status: 'sufficient',
          message: '',
          insights: [insight],
        }),
    },
  })
  await expect(cloudGeminiClient.generate(req, 'gemini-3.5-flash-lite')).rejects.toThrow(
    'outside the supplied sources',
  )
  sdk.generate.mockResolvedValueOnce({
    response: {
      text: () =>
        JSON.stringify({
          status: 'sufficient',
          message: '',
          insights: Array(6).fill({ ...insight, claims: [{ text: 'A claim.', sources: [1] }] }),
        }),
    },
  })
  await expect(cloudGeminiClient.generate(req, 'gemini-3.5-flash-lite')).rejects.toThrow()
})
it('sends labeled page images through the verified synthesis route', async () => {
  const req = deepDivePrompt('topic', 'Paper', [{ kind: 'page', page: 3, data: 'base64-image' }])
  sdk.model.mockReturnValue({ generateContent: sdk.generate })
  sdk.generate.mockResolvedValue({
    response: {
      text: () =>
        JSON.stringify({
          status: 'insufficient',
          message: 'The page does not address this topic.',
          insights: [],
        }),
    },
  })
  await cloudGeminiClient.generate(req, 'gemini-3.5-flash-lite')
  expect(sdk.check).toHaveBeenCalledOnce()
  expect(sdk.generate).toHaveBeenCalledWith(
    [
      req.text,
      'Evidence [1]: PDF page 3',
      { type: 'inlineData', inlineData: { mimeType: 'image/jpeg', data: 'base64-image' } },
    ],
    { timeout: 30_000 },
  )
  await expect(
    cloudGeminiClient.generate({ ...req, task: 'question' }, 'gemini-3.5-flash-lite'),
  ).rejects.toThrow('only supported')
  expect(sdk.generate).toHaveBeenCalledOnce()
})
it('requires connectivity and App Check before sending a structured Firebase AI Logic request', async () => {
  const req = questionPrompt('excerpt')
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  await expect(cloudGeminiClient.generate(req, 'gemini-3.5-flash-lite')).rejects.toThrow('internet')
  online.mockReturnValue(true)
  sdk.check.mockRejectedValueOnce(Error('unverified'))
  await expect(cloudGeminiClient.generate(req, 'gemini-3.5-flash-lite')).rejects.toThrow(
    'unverified',
  )
  expect(sdk.model).not.toHaveBeenCalled()
  sdk.model.mockReturnValue({ generateContent: sdk.generate })
  sdk.generate.mockResolvedValue({ response: { text: () => '{"question":"What changes?"}' } })
  await expect(cloudGeminiClient.generate(req, 'gemini-3.5-flash-lite')).resolves.toEqual({
    question: 'What changes?',
  })
  expect(sdk.model).toHaveBeenCalledWith(undefined, {
    mode: InferenceMode.ONLY_IN_CLOUD,
    inCloudParams: {
      model: 'gemini-3.5-flash-lite',
      systemInstruction: expect.any(String),
      generationConfig: {
        responseMimeType: 'application/json',
        responseJsonSchema: expect.objectContaining({ required: ['question'] }),
      },
    },
  })
  online.mockRestore()
})

it('tries Flash-Lite first and uses a shorter backup attempt for a server error', async () => {
  const req = questionPrompt('Compression improves throughput.')
  sdk.model.mockReturnValue({ generateContent: sdk.generate })
  sdk.generate
    .mockRejectedValueOnce(new AIError(AIErrorCode.FETCH_ERROR, 'Server error', { status: 500 }))
    .mockResolvedValueOnce({
      response: { text: () => '{"question":"How does compression improve throughput?"}' },
    })
  await expect(cloudGeminiClient.generate(req, 'gemini-3.5-flash-lite')).resolves.toEqual({
    question: 'How does compression improve throughput?',
  })
  expect(sdk.model.mock.calls.map(([, options]) => options.inCloudParams.model)).toEqual([
    'gemini-3.5-flash-lite',
    'gemini-3.8-flash',
  ])
  expect(sdk.generate).toHaveBeenNthCalledWith(1, req.text, { timeout: 20_000 })
  expect(sdk.generate).toHaveBeenNthCalledWith(2, req.text, { timeout: 10_000 })
  expect(sdk.check).toHaveBeenCalledOnce()
  expect(sdk.model.mock.calls[1][1].inCloudParams.systemInstruction).toBe(
    sdk.model.mock.calls[0][1].inCloudParams.systemInstruction,
  )
})

it.each([
  {
    request: questionPrompt('La compresión reduce el tamaño de los datos transmitidos.'),
    response: { question: '¿Cómo reduce la compresión el tamaño de los datos?' },
    instruction: 'language of the source excerpt',
  },
  {
    request: questionPrompt('Kompresi mengurangi ukuran data yang dikirim.'),
    response: { question: 'Bagaimana kompresi mengurangi ukuran data?' },
    instruction: 'language of the source excerpt',
  },
  {
    request: evaluationPrompt('Compression reduces transmitted data size.', [
      { question: 'How does compression help?', answer: 'Kompresi mengurangi ukuran data.' },
    ]),
    response: { verdict: 'mastered', reasoning: 'Jawaban menjelaskan manfaat kompresi.' },
    instruction: 'language of the latest substantive answer',
  },
  {
    request: evaluationPrompt('Compression reduces transmitted data size.', [
      { question: 'Bagaimana kompresi membantu?', answer: 'Tidak tahu.' },
    ]),
    response: {
      verdict: 'missed',
      reasoning: 'Jawaban belum menjelaskan mekanismenya.',
      grounded_explanation: 'Kompresi mengurangi ukuran data yang dikirim.',
    },
    instruction: 'Accept equivalent terminology across languages',
  },
  {
    request: deepDivePrompt('Apa keterbatasan metode ini?', 'English paper', documentEvidence([
      makeCitation(
        { id: 'doc', title: 'English paper', sourceUrl: 'https://paper.test', authors: [] },
        { text: 'Compression reduces transmitted data size.', locator: { page: 1 } },
        [],
      ),
    ], 'doc')),
    response: {
      status: 'insufficient',
      message: 'Bukti yang tersedia belum cukup untuk menjawab pertanyaan ini.',
      insights: [],
    },
    instruction: "language of the reader's topic query",
  },
])('preserves multilingual structured output for $request.task', async ({ request, response, instruction }) => {
  sdk.model.mockReturnValue({ generateContent: sdk.generate })
  sdk.generate.mockResolvedValue({ response: { text: () => JSON.stringify(response) } })

  await expect(cloudGeminiClient.generate<unknown>(request, 'gemini-3.5-flash-lite')).resolves.toEqual(response)

  const options = sdk.model.mock.calls[0][1].inCloudParams
  expect(options.systemInstruction).toContain(instruction)
  expect(options.systemInstruction).toContain('enum values, and citation numbers')
  expect(options.generationConfig.responseMimeType).toBe('application/json')
  expect(sdk.generate).toHaveBeenCalledWith(request.text, {
    timeout: request.task === 'synthesis' ? 30_000 : 20_000,
  })
})

it('bounds synthesis and reports the timeout without another cloud request', async () => {
  const quote = makeCitation(
    { id: 'd', title: 'Paper', sourceUrl: 'https://paper.test', authors: [] },
    { text: 'Excerpt.', locator: { page: 1 } },
    [],
  )
  const req = deepDivePrompt('Topic', quote.paperTitle, documentEvidence([quote], quote.documentId))
  sdk.model.mockReturnValue({ generateContent: sdk.generate })
  sdk.generate.mockRejectedValueOnce(new DOMException('Timeout has expired.', 'AbortError'))
  await expect(cloudGeminiClient.generate(req, 'gemini-3.5-flash-lite')).rejects.toThrow(
    'Cloud Gemini timed out',
  )
  expect(sdk.generate).toHaveBeenCalledExactlyOnceWith(req.text, { timeout: 30_000 })
  expect(sdk.model).toHaveBeenCalledOnce()
})

it('surfaces a cloud permissions error without retrying on another model', async () => {
  const rejected = new AIError(AIErrorCode.FETCH_ERROR, 'Permission denied', { status: 403 })
  sdk.model.mockReturnValue({ generateContent: sdk.generate })
  sdk.generate.mockRejectedValueOnce(rejected)
  await expect(
    cloudGeminiClient.generate(questionPrompt('Excerpt.'), 'gemini-3.5-flash-lite'),
  ).rejects.toBe(rejected)
  expect(sdk.model).toHaveBeenCalledOnce()
})
