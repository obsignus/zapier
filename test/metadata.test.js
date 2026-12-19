const fs = require('node:fs');
const path = require('node:path');

const App = require('../index');
const pkg = require('../package.json');

const root = path.join(__dirname, '..');
const text = (file) => fs.readFileSync(path.join(root, file), 'utf8');

// Every text a user of Zapier reads: labels, descriptions and help of the fields.
function shownTexts() {
  const texts = [App.authentication.fields.map((field) => field.helpText).join('\n')];
  for (const create of Object.values(App.creates)) {
    texts.push(create.display.label, create.display.description);
    for (const field of create.operation.inputFields) texts.push(field.label, field.helpText || '');
    for (const field of create.operation.outputFields) texts.push(field.label);
  }
  return texts.join('\n');
}

describe('Published texts', () => {
  it('give the version of package.json its section in the changelog', () => {
    expect(text('CHANGELOG.md')).toMatch(new RegExp(`^## ${pkg.version.replace(/\./g, '\\.')}$`, 'm'));
    expect(App.version).toBe(pkg.version);
  });

  it('name no price, no seal and no provider, and use no ASCII ellipsis or em dash', () => {
    for (const [name, content] of [
      ['README.md', text('README.md')],
      ['CHANGELOG.md', text('CHANGELOG.md')],
      ['fields', shownTexts()],
    ]) {
      expect([name, content.match(/€|\bEUR\b|\$\s?\d|\bseal|Certigna/i)]).toEqual([name, null]);
      expect([name, content.match(/\.\.\.|\u2014/)]).toEqual([name, null]);
    }
  });

  it('say what a time stamp is, who issues it, and that only the hash reaches Obsignus', () => {
    const readme = text('README.md');
    expect(readme).toContain('a qualified trust service provider under the EU eIDAS regulation');
    expect(readme).toContain('the document itself never reaches Obsignus');
    expect(readme).toContain('It is not a signature');
  });

  it('send the key only to the API, with the User-Agent of this version', () => {
    expect(text('middleware.js')).toContain("const API_BASE = 'https://api.obsignus.com/v1'");
    expect(require('../middleware').USER_AGENT).toBe(`zapier-obsignus/${pkg.version}`);
  });
});
