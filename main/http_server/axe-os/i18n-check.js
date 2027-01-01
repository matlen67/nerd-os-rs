// Compares the keys of all language files with en.json
const fs = require('fs');
const path = require('path');

const directory = path.join(__dirname, 'src/assets/i18n');

const keys = (file) => {
    const sections = JSON.parse(fs.readFileSync(path.join(directory, file), 'utf8'));
    return Object.keys(sections).flatMap(s => Object.keys(sections[s]).map(k => `${s}.${k}`));
};

const reference = keys('en.json');

for (const file of fs.readdirSync(directory).filter(f => f !== 'en.json')) {
    const current = keys(file);
    const missing = reference.filter(k => !current.includes(k));
    const extra = current.filter(k => !reference.includes(k));

    console.log(`${file}: ${missing.length} missing, ${extra.length} extra`);
    missing.forEach(k => console.log(`  - ${k}`));
    extra.forEach(k => console.log(`  + ${k}`));

    if (missing.length || extra.length) process.exitCode = 1;
}
