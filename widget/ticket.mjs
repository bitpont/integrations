// Append only at the UI boundary. Quote matching uses the original catalogue URL.
export function ticketUrl(market){
  return market.url+(market.kind==='swap'?'#swap-workspace':'#bridgeTicket');
}
