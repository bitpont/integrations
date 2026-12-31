let url = 'https://www.bitpont.com/api/v1/read/ostium.markets'
generate {|cursor|
    if $cursor != null {
        let query = {cursor: $cursor} | url build-query
        let page = http get $"($url)?($query)" | get data
        {out: $page.rows, next: $page.nextCursor}
    }
} '0' | first 2 | flatten | select pairId from to
