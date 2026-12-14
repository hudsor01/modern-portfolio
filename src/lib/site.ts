// Single nav source (navbar + navigation JSON-LD).
export const navConfig = {
  mainNav: [
    { title: 'Home', href: '/' },
    { title: 'About', href: '/about' },
    { title: 'Projects', href: '/projects' },
    { title: 'Blog', href: '/blog' },
    { title: 'Tools', href: '/tools' },
    // Prefetching /resume makes React preload its print-font CSS on the current page, which nothing there uses (PERF-02).
    { title: 'Resume', href: '/resume', prefetch: false },
    { title: 'Contact', href: '/contact' },
  ],
}
