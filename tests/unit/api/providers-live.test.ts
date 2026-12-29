/** What the providers do with real-shaped replies, good and bad. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DataForSEOProvider } from '@/lib/api/providers/dataforseo'
import { GoogleAdsProvider } from '@/lib/api/providers/google-ads'
import { SerpService } from '@/lib/api/serp-service'

const options = {
  matchType: 'phrase' as const,
  location: 'United States',
  language: 'en',
}
const fetchMock = vi.fn()
const reply = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }))
const task = (result: unknown[], over: object = {}) => ({
  status_code: 20000,
  tasks: [{ status_code: 20000, result, ...over }],
})
const noCredit = {
  status_code: 20000,
  tasks: [
    { status_code: 40200, status_message: 'Payment Required.', result: null },
  ],
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  vi.stubEnv('DATAFORSEO_API_LOGIN', 'me')
  vi.stubEnv('DATAFORSEO_API_PASSWORD', 'secret')
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('DataForSEO', () => {
  it('reads volume, difficulty, cost and trends, oldest month first', async () => {
    fetchMock.mockReturnValue(
      reply(
        task([
          {
            keyword: 'trail shoes',
            search_volume: 5400,
            competition: 'HIGH',
            competition_index: 97,
            cpc: 1.2,
            monthly_searches: [
              { year: 2026, month: 2, search_volume: 6000 },
              { year: 2026, month: 1, search_volume: 5000 },
              { year: 2025, month: 12 },
              { search_volume: 1 },
            ],
          },
        ])
      )
    )
    const [found, missing] = await new DataForSEOProvider().getKeywordData(
      ['Trail Shoes', 'nobody searches this'],
      options
    )
    expect(found).toMatchObject({
      keyword: 'Trail Shoes',
      searchVolume: 5400,
      competition: 'high',
      cpc: 1.2,
    })
    expect(found!.trends).toEqual([
      { year: 2025, month: 12, volume: 0 },
      { year: 2026, month: 1, volume: 5000 },
      { year: 2026, month: 2, volume: 6000 },
    ])
    expect(missing).toMatchObject({ searchVolume: 0 })
    const [, sent] = fetchMock.mock.calls[0]!
    expect(sent.headers.Authorization).toBe(
      `Basic ${Buffer.from('me:secret').toString('base64')}`
    )
  })

  it('out of credit is an error, not zero searches', async () => {
    const provider = new DataForSEOProvider()
    fetchMock.mockImplementation(() => reply(noCredit))
    await expect(provider.getKeywordData(['a'], options)).rejects.toThrow(
      'Payment Required'
    )
    await expect(provider.getRelatedKeywords!('a', options)).rejects.toThrow(
      'Payment Required'
    )
  })

  it.each([
    ['a server error', () => reply('down', 500), /500/],
    [
      'an error code',
      () => reply({ status_code: 40100, status_message: 'Not authorized' }),
      /Not authorized/,
    ],
    ['no connection', () => Promise.reject(new Error('offline')), /offline/],
    ['a strange failure', () => Promise.reject('odd'), /unknown error/],
  ])('reports %s', async (_name, result, message) => {
    fetchMock.mockImplementation(result)
    await expect(
      new DataForSEOProvider().getKeywordData(['a'], options)
    ).rejects.toThrow(message)
  })

  it('stops calling a service that keeps failing, and says when to retry', async () => {
    const provider = new DataForSEOProvider()
    fetchMock.mockImplementation(() => Promise.reject(new Error('offline')))
    for (let i = 0; i < 5; i++)
      await expect(provider.getKeywordData(['a'], options)).rejects.toThrow(
        'offline'
      )
    await expect(provider.getKeywordData(['a'], options)).rejects.toThrow(
      /temporarily unavailable/
    )
    expect(fetchMock).toHaveBeenCalledTimes(5)
    expect(provider.isHealthy()).toBe(false)
    expect(provider.getCircuitBreakerStats().state).toBe('OPEN')
  })

  it('copes with a reply that has no code or no tasks', async () => {
    fetchMock.mockImplementation(() => reply({}))
    const [row] = await new DataForSEOProvider().getKeywordData(['a'], options)
    expect(row!.searchVolume).toBe(0)
    fetchMock.mockImplementation(() => reply({ status_code: 20000, tasks: [] }))
    expect(
      await new DataForSEOProvider().getRelatedKeywords!('a', options)
    ).toEqual([])
  })
})

describe('Google Ads', () => {
  const metrics = (over: object) => ({
    results: [
      {
        keyword_plan_ad_group_keyword: { text: 'k' },
        keyword_plan_keyword_historical_metrics: over,
      },
    ],
  })
  const ask = (body: unknown, over: object = {}) => {
    for (const name of [
      'CLIENT_ID',
      'CLIENT_SECRET',
      'DEVELOPER_TOKEN',
      'REFRESH_TOKEN',
      'CUSTOMER_ID',
    ])
      vi.stubEnv(`GOOGLE_ADS_${name}`, 'x-1')
    fetchMock.mockReset()
    fetchMock.mockImplementationOnce(() => reply({ access_token: 't' }))
    fetchMock.mockImplementationOnce(() =>
      body instanceof Response ? Promise.resolve(body) : reply(body)
    )
    return new GoogleAdsProvider().getKeywordData(['K'], {
      ...options,
      ...over,
    })
  }

  it.each([
    [
      {
        avg_monthly_searches: 900,
        competition: 'HIGH',
        low_top_of_page_bid_micros: 5e6,
        high_top_of_page_bid_micros: 7e6,
      },
      { cpc: 6, competition: 'high', intent: 'transactional', difficulty: 50 },
    ],
    [
      {
        competition: 'MEDIUM',
        low_top_of_page_bid_micros: 2e6,
        high_top_of_page_bid_micros: 4e6,
      },
      { cpc: 3, competition: 'medium', intent: 'commercial' },
    ],
    [
      { avg_monthly_searches: 20000, competition: 'LOW', competition_index: 0 },
      { competition: 'low', intent: 'informational', difficulty: 0 },
    ],
    [
      { avg_monthly_searches: 10, competition: '?' },
      { competition: 'medium', intent: 'navigational' },
    ],
    [{ avg_monthly_searches: 5000 }, { intent: 'informational' }],
  ])('turns %o into %o', async (given, expected) => {
    expect((await ask(metrics(given)))[0]).toMatchObject(expected)
  })

  it('knows its places and languages, and refuses others', async () => {
    for (const location of [
      'United Kingdom',
      'Canada',
      'Australia',
      'Germany',
      'France',
      'India',
      'Worldwide',
      undefined,
    ])
      expect(await ask({}, { location })).toHaveLength(1)
    for (const language of ['en-GB', 'es', 'fr', 'de', undefined])
      expect(await ask({}, { language, matchType: 'exact' })).toHaveLength(1)
    await expect(ask({}, { location: 'Mars' })).rejects.toThrow(/Mars/)
    await expect(ask({}, { language: 'xx' })).rejects.toThrow(/xx/)
  })

  it('refuses oversized batches and reports failures', async () => {
    vi.stubEnv('GOOGLE_ADS_CUSTOMER_ID', '1')
    await expect(ask(new Response('no', { status: 403 }))).rejects.toThrow(
      /403/
    )
    const provider = new GoogleAdsProvider()
    await expect(
      provider.getKeywordData(Array(201).fill('a'), options)
    ).rejects.toThrow(/Too many/)
    await expect(
      provider.getKeywordData(['a'.repeat(8001)], options)
    ).rejects.toThrow(/too large/)
    fetchMock.mockReset()
    fetchMock.mockImplementationOnce(() => reply('bad', 401))
    await expect(provider.getKeywordData(['a'], options)).rejects.toThrow(
      /token refresh failed/
    )
    fetchMock.mockImplementationOnce(() => Promise.reject('odd'))
    await expect(provider.getKeywordData(['a'], options)).rejects.toThrow(
      /unknown error/
    )
  })
})

describe('content briefs', () => {
  const organic = (n: number, words?: number) => ({
    type: 'organic',
    rank_group: n,
    title: `${n}. Best trail shoes tested | Site`,
    url: `https://s${n}.example/a`,
    domain: `s${n}.example`,
    description: 'Trail shoes compared for grip',
    extra: words ? { word_count: words } : undefined,
  })

  it('builds the brief from the live results', async () => {
    fetchMock.mockReturnValue(
      reply(
        task([
          {
            se_results_count: 1234,
            items: [
              ...[1, 2, 3, 4, 5, 6].map(n => organic(n, n * 1000)),
              { type: 'organic' },
              {
                type: 'people_also_ask',
                title: 'Are trail shoes waterproof?',
                expanded_element: [
                  { title: 'Are trail shoes waterproof?' },
                  { title: 'How long do they last?' },
                  {},
                ],
              },
              { type: 'people_also_ask' },
              { type: 'video' },
            ],
          },
        ])
      )
    )
    const brief = await new SerpService().generateContentBrief(
      'trail shoes',
      'AU'
    )
    expect(brief).toMatchObject({
      mockData: false,
      provider: 'DataForSEO',
      totalResults: 1234,
      recommendedWordCount: { min: 2800, max: 4550, average: 3500 },
    })
    expect(brief.serpResults).toHaveLength(7)
    expect(brief.topics[0]).toMatchObject({ frequency: 6, importance: 'high' })
    expect(brief.questionsToAnswer.map(q => q.question)).toContain(
      'How long do they last?'
    )
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body)[0]).toMatchObject({
      location_code: 2036,
    })
  })

  it.each([
    ['out of credit', () => reply(noCredit)],
    ['a server error', () => reply('x', 500)],
    ['an error code', () => reply({ status_code: 40000 })],
  ])('never passes %s off as live results', async (_name, result) => {
    fetchMock.mockImplementation(result)
    const brief = await new SerpService().generateContentBrief('x', 'nowhere')
    expect(brief).toMatchObject({
      mockData: true,
      provider: 'DataForSEO (fallback to mock)',
    })
    vi.stubEnv('NODE_ENV', 'production')
    await expect(new SerpService().getSerpResults('x')).rejects.toMatchObject({
      status: 502,
    })
  })

  it('refuses in production without a key', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('DATAFORSEO_API_LOGIN', '')
    await expect(new SerpService().getSerpResults('x')).rejects.toMatchObject({
      status: 503,
    })
  })
})
