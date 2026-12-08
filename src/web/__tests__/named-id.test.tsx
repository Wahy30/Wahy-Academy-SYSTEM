import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { NamedId } from '../ui/components';
describe('NamedId', () => {
  it('shows the name first and the short id as small secondary text with the full id in title', () => {
    const html = renderToStaticMarkup(<NamedId name="Fake Family" id="01M8S4TWYHM3XH65WCPRN4ZV11" />);
    expect(html).toContain('Fake Family'); expect(html).toContain('title="01M8S4TWYHM3XH65WCPRN4ZV11"');
    expect(html).toContain('named-id');
  });
  it('without a name shows only the short id', () => {
    const html = renderToStaticMarkup(<NamedId id="01M8S4TWYHM3XH65WCPRN4ZV11" />);
    expect(html).toContain('named-id-only'); expect(html).not.toContain('<bdi');
  });
});
