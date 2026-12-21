import { render } from '@testing-library/react'
import { createContext } from 'react'
import { prerender } from 'react-dom/static'

const SharedContext = createContext('none')

/** Fizz renders a provider of one context, then the client renders it: the order that warns. */
export async function renderSharedContextFizzThenClient(): Promise<void> {
  await prerender(<SharedContext.Provider value="fizz">prerendered</SharedContext.Provider>)
  render(<SharedContext.Provider value="client">rendered</SharedContext.Provider>)
}
