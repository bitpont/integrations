// Enable the mcp feature on agent_sdk.
use agent_sdk::mcp::{McpAuth, McpClient, McpContent, StreamableHttpTransport};
use serde_json::json;

#[tokio::main(flavor = "current_thread")]
async fn main() -> anyhow::Result<()> {
    let transport =
        StreamableHttpTransport::new("https://www.bitpont.com/api/v1/mcp", McpAuth::None)?;
    let client = McpClient::new(transport, "bitpont".to_string()).await?;
    let result = client
        .call_tool(
            "bitpont_getToolPermissions",
            json!({"name": "solana-perps.book"}),
        )
        .await?;
    client.close().await?;

    anyhow::ensure!(!result.is_error, "permissions lookup failed");
    for item in result.content {
        if let McpContent::Text { text } = item {
            println!("{text}");
        }
    }
    Ok(())
}
