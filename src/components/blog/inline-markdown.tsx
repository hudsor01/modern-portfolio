import { parseInlineEmphasis } from '@/lib/inline-emphasis'

interface InlineMarkdownProps {
  value: string
}

/**
 * A post title with its inline emphasis rendered, by the parser the excerpt
 * stripper also uses (inline-emphasis.ts), so `Stage__c`, `snake_case` and
 * `2 * 3 * 4` stay literal, a backslash escape shows its character and a code
 * span its contents as text. Plain runs render as bare text, never wrapped, so
 * a link's accessible name keeps the spaces between runs.
 */
export function InlineMarkdown({ value }: InlineMarkdownProps) {
  return (
    <>
      {parseInlineEmphasis(value).map((segment, index) => {
        const key = `${index}-${segment.text}`
        if (segment.strong && segment.em) {
          return (
            <strong key={key} className="text-foreground">
              <em className="italic">{segment.text}</em>
            </strong>
          )
        }
        if (segment.strong) {
          return (
            <strong key={key} className="text-foreground">
              {segment.text}
            </strong>
          )
        }
        if (segment.em) {
          return (
            <em key={key} className="italic">
              {segment.text}
            </em>
          )
        }
        return segment.text
      })}
    </>
  )
}
