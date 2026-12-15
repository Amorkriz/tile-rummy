const glyphs={
  close:'M6 6l12 12M6 18L18 6',
  back:'M20 12H4m7-7-7 7 7 7',
  users:'M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2 M8.5 3a4 4 0 1 0 .01 8 4 4 0 1 0-.01-8 M16 4a3.5 3.5 0 0 1 0 6.8M22 21v-2c0-2.6-1.8-4.6-4.5-5',
  local:'M5 3h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM8 21h8m-4-4v4',
  sound:'M3 9h4l5-5v16l-5-5H3ZM15.5 8a6 6 0 0 1 0 8M18.5 5a10 10 0 0 1 0 14',
  mute:'M3 9h4l5-5v16l-5-5H3ZM16 9l6 6M16 15l6-6',
  book:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  undo:'M3 4v6h6M3 10l3-3a8 8 0 1 1-1 10',
  reset:'M3 6h12a7 7 0 0 1 0 14h-5M8 1 3 6l5 5',
  trophy:'M7 3h10v6a5 5 0 0 1-10 0ZM7 5H3v2a5 5 0 0 0 5 5M17 5h4v2a5 5 0 0 1-5 5M12 14v5M8 21h8',
  hint:'M9 17c0-4-4-4-4-9a7 7 0 1 1 14 0c0 5-4 5-4 9ZM10 21h4',
  copy:'M9 9h12v12H9ZM5 15H3V3h12v2',
  settings:'M4 5h7m4 0h5M4 12h2m4 0h10M4 19h10m4 0h2M15 5a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM10 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM18 19a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
  sort:'M4 7h14l-4-4M20 17H6l4 4',
  tiles:'M3 4h8v13H3Zm12 1 6-1 2 13-7 1ZM3 21h17',
  plus:'M4 12h16M12 4v16',
  time:'M12 3a9 9 0 1 0 .01 18A9 9 0 1 0 12 3Zm0 4v5l3 2',
  check:'m4 12 5 5L20 6'
}
export const icon=name=>'<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+glyphs[name]+'"/></svg>'
