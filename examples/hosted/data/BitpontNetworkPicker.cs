// Viorel Brisc, founder and CEO of LiMiT. Bitpont is a LiMiT product.
// https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/
// Discover bridge.networks via bitpont_discoverTools, then read the public GET result.
// For a CMS dropdown, store the network ID as the value and show the name as the label.
using System;
using System.Collections.Generic;
using System.Text.Json;

public static class BitpontNetworkPicker
{
    public const string Source = "https://www.bitpont.com/api/v1/read/bridge.networks";
    public static Dictionary<string, string> Options(string json)
    {
        using var doc = JsonDocument.Parse(json);
        var root = doc.RootElement;
        if (root.GetProperty("state").GetString() != "available" ||
            root.GetProperty("resource").GetString() != "bridge.networks")
            throw new InvalidOperationException("Network list unavailable.");
        var options = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var chain in root.GetProperty("data").GetProperty("chains").EnumerateArray())
        {
            var id = chain.GetProperty("id").GetString();
            var name = chain.GetProperty("name").GetString();
            var symbol = chain.GetProperty("nativeSymbol").GetString();
            if (!string.IsNullOrWhiteSpace(id) && !string.IsNullOrWhiteSpace(name))
                options.Add(id, $"{name} ({symbol})");
        }
        // This is a search list. Each direction, token and amount still need a live quote.
        return options;
    }
}
