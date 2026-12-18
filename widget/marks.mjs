const eth='<path fill="#fff" d="M16 3 8 16l8 5 8-5z M16 23l-8-5 8 11 8-11z"/><path fill="#aebff4" d="M16 3v18l8-5z M16 23v6l8-11z"/>';
const marks={
 ETH:['#6179de',eth], WETH:['#8064d0',eth],
 USDC:['#2775ca','<g stroke="white" fill="none" stroke-width="1.7" stroke-linecap="round"><path d="M20 12c-1-4-8-3-8 .5s8 1.5 8 6c0 3.8-7 4.7-8 .5M16 8v2m0 12v2M11 6a11 11 0 0 0 0 20M21 6a11 11 0 0 1 0 20"/></g>'],
 USDT:['#199b7f','<path stroke="white" stroke-width="3" d="M8 9h16M16 9v16"/><ellipse cx="16" cy="15" rx="10" ry="2" fill="none" stroke="white"/>'],
 SOL:['#101119','<path fill="#60edb4" d="M9 8h17l-3 4H6z"/><path fill="#6ba6f6" d="M6 14h17l3 4H9z"/><path fill="#ae72fa" d="M9 20h17l-3 4H6z"/>'],
 WBNB:['#f5ba10','<path d="M16 5 9 12l3 3 4-4 4 4 3-3zM16 27 9 20l3-3 4 4 4-4 3 3zM4 16l3-3 3 3-3 3zM22 16l3-3 3 3-3 3zM13 16l3-3 3 3-3 3z" fill="#fff"/>']
};
export function icon(symbol){
 const [fill,art]=marks[symbol];
 return '<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="16" fill="'+fill+'"/>'+art+'</svg>';
}
