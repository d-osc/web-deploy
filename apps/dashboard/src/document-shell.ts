import { html, head, body, title, meta, div, script, link } from '@elitjs/el';

export function documentShell() {
  return html(
    head(
      meta({ charset: 'UTF-8' }),
      meta({ name: 'viewport', content: 'width=device-width, initial-scale=1' }),
      title('Web Deploy'),
      link({ rel: 'stylesheet', href: '/styles.css' })
    ),
    body(
      div({ id: 'app' }),
      script({ type: 'module', src: '/src/main.ts' })
    )
  );
}
