import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import TranslationSample from '../TranslationSample'

describe('TranslationSample', () => {
  it('starts with the glossary on and highlights the names', () => {
    const { container } = render(<TranslationSample />)
    expect(screen.getByRole('button', { name: 'มีคลังคำศัพท์' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'ไม่มีคลังคำศัพท์' })).toHaveAttribute('aria-pressed', 'false')
    expect(container.querySelectorAll('mark').length).toBeGreaterThan(0)
    expect(screen.getAllByText('หลินฟาน').length).toBeGreaterThan(0)
  })

  it('shows inconsistent names and no highlights without the glossary', () => {
    const { container } = render(<TranslationSample />)
    fireEvent.click(screen.getByRole('button', { name: 'ไม่มีคลังคำศัพท์' }))
    expect(screen.getByRole('button', { name: 'ไม่มีคลังคำศัพท์' })).toHaveAttribute('aria-pressed', 'true')
    expect(container.querySelectorAll('mark').length).toBe(0)
    expect(container.textContent).toContain('หลิน เฟิง')
    expect(container.textContent).toContain('ฟาน')
    expect(container.textContent).toContain('ไม่มีคลังคำศัพท์: ชื่อเดียวกันแปลไม่เหมือนกันในแต่ละจุด')
  })

  it('switches back to the glossary version', () => {
    const { container } = render(<TranslationSample />)
    fireEvent.click(screen.getByRole('button', { name: 'ไม่มีคลังคำศัพท์' }))
    fireEvent.click(screen.getByRole('button', { name: 'มีคลังคำศัพท์' }))
    expect(container.querySelectorAll('mark').length).toBeGreaterThan(0)
    expect(container.textContent).not.toContain('หลิน เฟิง')
  })

  it('is labelled as a sample, not user output', () => {
    render(<TranslationSample />)
    expect(screen.getByText(/ข้อความสาธิตที่เราเขียนขึ้น/)).toBeInTheDocument()
  })
})
