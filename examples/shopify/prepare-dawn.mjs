// Build an optional page-cart section locally. Never write into a merchant's theme.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const source = readFileSync(new URL('bitpont-usdc.liquid', import.meta.url), 'utf8');
const parts = source.split('{% schema %}');
if (parts.length !== 2) throw new Error('Expected one cart section schema');
const section = `{%- if settings.cart_type == 'page' or settings.cart_type == 'notification' -%}
  {%- capture bitpont_help -%}
${parts[0].trim()}
  {%- endcapture -%}
  {%- assign bitpont_help = bitpont_help | strip -%}
  {%- if bitpont_help != '' -%}
    <template data-bitpont-dawn-v2>{{ bitpont_help }}</template>
    <div data-bitpont-help></div>
    <script src="{{ 'bitpont-dawn.js' | asset_url }}" defer="defer"></script>
  {%- endif -%}
{%- endif -%}

{% schema %}${parts[1]}`;

// A new folder for both files prevents mixing revisions or overwriting local edits.
mkdirSync('bitpont-dawn');
mkdirSync('bitpont-dawn/assets');
mkdirSync('bitpont-dawn/sections');
copyFileSync(new URL('bitpont-dawn.js', import.meta.url), 'bitpont-dawn/assets/bitpont-dawn.js');
writeFileSync('bitpont-dawn/sections/bitpont-usdc.liquid', section);
console.log('Prepared bitpont-dawn/assets/bitpont-dawn.js and bitpont-dawn/sections/bitpont-usdc.liquid');
