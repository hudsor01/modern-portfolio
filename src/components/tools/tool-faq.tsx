export function ToolFaq({ faqs }: { faqs: ReadonlyArray<{ question: string; answer: string }> }) {
  return (
    <section className="mt-12 max-w-3xl">
      <h2 className="mb-6">Frequently asked questions</h2>
      <dl className="space-y-6">
        {faqs.map((faq) => (
          <div key={faq.question}>
            <dt className="font-semibold text-foreground">{faq.question}</dt>
            <dd className="mt-1 text-muted-foreground leading-relaxed">{faq.answer}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
