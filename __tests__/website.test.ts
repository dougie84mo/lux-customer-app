import { websiteHref } from '@/lib/website';

describe('websiteHref', () => {
  it('adds https:// when no scheme was typed', () => {
    expect(websiteHref('myshop.com')).toBe('https://myshop.com');
    expect(websiteHref('www.myshop.com')).toBe('https://www.myshop.com');
    expect(websiteHref('instagram.com/myshop?x=1')).toBe('https://instagram.com/myshop?x=1');
    expect(websiteHref('  shop.example.co.uk  ')).toBe('https://shop.example.co.uk');
    expect(websiteHref('myshop.com:8080/book')).toBe('https://myshop.com:8080/book');
  });

  it('keeps a typed http or https scheme', () => {
    expect(websiteHref('http://myshop.com')).toBe('http://myshop.com');
    expect(websiteHref('HTTPS://MyShop.com/a')).toBe('HTTPS://MyShop.com/a');
  });

  it('refuses anything that is not a web address', () => {
    expect(websiteHref(null)).toBeNull();
    expect(websiteHref('')).toBeNull();
    expect(websiteHref('my shop.com')).toBeNull();
    expect(websiteHref('myshop')).toBeNull();
    expect(websiteHref('me@myshop.com')).toBeNull();
    expect(websiteHref('.com')).toBeNull();
  });

  it('never returns another scheme', () => {
    expect(websiteHref('javascript:alert(1)')).toBeNull();
    expect(websiteHref('javascript://myshop.com/%0aalert(1)')).toBeNull();
    expect(websiteHref('data:text/html,hi.there')).toBeNull();
    expect(websiteHref('mailto:me@myshop.com')).toBeNull();
    expect(websiteHref('ftp://myshop.com')).toBeNull();
    expect(websiteHref('https://javascript:alert(1)')).toBeNull();
  });
});
