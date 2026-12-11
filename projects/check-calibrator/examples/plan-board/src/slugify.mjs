// SPDX-License-Identifier: MIT
// recipe-box: turn a recipe title into a URL slug. The known-good answer the example calibrates against.
export function slugify(title, max = 24) {
  const words = title.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').match(/[a-z0-9]+/g);
  if (words === null) return 'untitled';
  let slug = words.join('-');
  while (slug.length > max) slug = slug.slice(0, slug.lastIndexOf('-'));
  return slug;
}
