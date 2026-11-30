// jsdom 31 ships no type declarations and @types/jsdom has no 31.x release
// (it stops at 30.0.0). Declares only the surface src/lib/blog-sanitize.server.ts
// uses: an empty document's window, handed to DOMPurify.
declare module 'jsdom' {
  export class JSDOM {
    constructor(html?: string)
    readonly window: Window & typeof globalThis
  }
}
