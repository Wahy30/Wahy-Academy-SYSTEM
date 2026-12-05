import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';
const require = createRequire(import.meta.url);

export default function odooTemplates() {
  return {
    name: 'wahy-odoo-template-compiler',
    transform(_, id) {
      if (!id.endsWith('.xml?odoo-template')) return;
      const filename = id.slice(0, -'?odoo-template'.length);
      this.addWatchFile(filename);
      const window = new JSDOM().window;
      const previous = Object.getOwnPropertyDescriptors(globalThis);
      const names = ['document', 'Node', 'Element', 'DOMParser'];
      try {
        for (const name of names) {
          Object.defineProperty(globalThis, name, { configurable: true, value: window[name] });
        }
        const { compile } = require('@odoo/owl/dist/compiler.js');
        const xml = new window.DOMParser().parseFromString(readFileSync(filename, 'utf8'), 'text/xml');
        if (xml.querySelector('parsererror')) throw new Error(`Invalid Owl XML in ${filename}`);
        const templates = [...xml.querySelectorAll('[t-name]')].map(template => {
          const name = template.getAttribute('t-name');
          return `${JSON.stringify(name)}: ${compile(template).toString()}`;
        });
        return `export default {${templates.join(',\n')}};`;
      } finally {
        for (const name of names) {
          if (previous[name]) Object.defineProperty(globalThis, name, previous[name]);
          else delete globalThis[name];
        }
        window.close();
      }
    },
  };
}
