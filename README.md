# KeyFlash

[![MIT License](https://img.shields.io/badge/License-MIT-green.svg)](https://opensource.org/licenses/MIT)
[![Built by BuildProven](https://img.shields.io/badge/Built%20by-BuildProven-blue)](https://buildproven.ai)

Keyword research without the monthly subscription. Bring your own DataForSEO API key, pay DataForSEO only for what you look up, and run it yourself. **Free and open source.**

I built it with Claude Code because I wanted volume and difficulty for a handful of keywords now and then, not another SEO tool billing me every month.

---

> **Built by [BuildProven](https://buildproven.ai)**, a program director's AI lab. Real builds, honest verdicts. By Brett Stark.

---

## Features

- **No subscription** - your own DataForSEO account, pay per lookup
- **Simple** - type keywords, get the numbers
- **Private** - turn off caching with `PRIVACY_MODE=true` and searches aren't stored
- **Try it free** - with no API key it runs on sample data, so you can poke around first

### Keyword Data Provided

- Monthly search volume
- Yearly volume trends
- Keyword difficulty (0-100)
- Search intent (Informational/Commercial/Transactional)
- CPC (cost-per-click)
- Competition level

### Batch Sizes

10, 20, 50, 100, or 200 keywords per search

## Quick Start

```bash
# Clone the repo
git clone https://github.com/buildproven/keyflash.git
cd keyflash

# Install dependencies
npm install

# Copy environment variables
cp .env.example .env.local

# Start development server
npm run dev
```

### Environment Setup

1. **DataForSEO API Key** (for real keyword data):
   - Sign up at [DataForSEO](https://dataforseo.com/)
   - Add credentials to `.env.local`:
     ```
     KEYWORD_API_PROVIDER=dataforseo
     DATAFORSEO_API_LOGIN=your_login
     DATAFORSEO_API_PASSWORD=your_password
     ```

2. **Redis** (optional: caching, saved searches and paid plans):
   - Use [Upstash](https://upstash.com/) (free tier available)
   - Or run locally: `npm run redis:start`

3. **Authentication**: searching needs a signed-in user. Without keys, Clerk runs in a temporary local mode. For your own:
   - Sign up at [Clerk](https://clerk.com/)
   - Add keys to `.env.local`

Without DataForSEO credentials, the app runs in mock mode with sample data.

## Target Users

- **Entrepreneurs** validating content ideas quickly
- **Content creators** researching topics for blogs and videos
- **Small marketing teams** who don't need enterprise tools
- **Freelancers** doing keyword research for clients
- **Developers** who want open source SEO tools

## Tech Stack

| Layer         | Technology                                  |
| ------------- | ------------------------------------------- |
| **Framework** | Next.js 16 (App Router)                     |
| **Language**  | TypeScript 5.9                              |
| **Styling**   | Tailwind CSS 4                              |
| **Caching**   | Upstash Redis                               |
| **APIs**      | DataForSEO                                  |
| **Hosting**   | Self-hosted (Vercel, Railway, Docker, etc.) |
| **Testing**   | Vitest + Playwright                         |

## Documentation

- [Requirements](docs/REQUIREMENTS.md) - Product requirements and features
- [Architecture](docs/ARCHITECTURE.md) - Technology stack and system design
- [Security](docs/SECURITY.md) - Security measures and best practices
- [Testing](docs/TESTING_STRATEGY.md) - Testing approach and coverage

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

## License

MIT License - see [LICENSE](LICENSE) for details.

---

> **[BuildProven](https://buildproven.ai)** · Built by Brett Stark
