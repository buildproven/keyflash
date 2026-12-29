/** Both pop-ups, used by keyboard and when things go wrong. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { ContentBriefModal } from '@/components/content-brief/content-brief-modal'
import { RelatedKeywordsModal } from '@/components/related-keywords/related-keywords-modal'

const fetchMock = vi.fn()
describe.each([
  ['content brief', ContentBriefModal],
  ['related keywords', RelatedKeywordsModal],
])('%s pop-up', (_name, Modal) => {
  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          error: 'Client Error',
          message: 'Try again in 5 minutes.',
        }),
        { status: 429 }
      )
    )
  })
  const open = (onClose = vi.fn()) => {
    const props = { keyword: 'k', location: 'US', onClose }
    const view = render(<Modal {...props} isOpen />)
    return {
      onClose,
      close: () => view.rerender(<Modal {...props} isOpen={false} />),
    }
  }

  it('shows the actual reason when it fails', async () => {
    open()
    expect(await screen.findByText('Try again in 5 minutes.')).toBeTruthy()
    expect(screen.queryByText('Client Error')).toBeNull()
  })

  it('closes on Escape and ignores other keys', () => {
    const { onClose } = open()
    fireEvent.keyDown(document, { key: 'a' })
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('keeps Tab inside, then returns to where you were', async () => {
    const before = document.body.appendChild(document.createElement('button'))
    before.focus()
    const { close } = open()
    const first = screen.getByLabelText('Close modal')
    expect(document.activeElement).toBe(first)
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(
      true
    )
    fireEvent.keyDown(document, { key: 'Tab' })
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(
      true
    )
    close()
    expect(document.activeElement).toBe(before)
    before.remove()
  })
})
