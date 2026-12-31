// Optional local smoke checks using the actual peer packages. No API connection.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Telegraf } from 'telegraf';
import { Bot } from 'grammy';
import {
  ApplicationCommandManager, ApplicationCommandOptionType, CommandInteractionOptionResolver,
  MessageFlags, ButtonStyle, ActionRowBuilder, InteractionContextType
} from 'discord.js';
import { createBitpontBot, discordCommand, discordMarketCommand } from './index.mjs';

const identity = { id: 1234, is_bot: true, username: 'testbot', first_name: 'Local' };
const market = 'bridge-base-usdc-ethereum-usdc';
const destination = 'https://www.bitpont.com/bridge/base/usdc/ethereum/usdc/';
const noNetwork = { transport: () => { throw Error('Unexpected quote'); } };

for (const name of ['Telegraf', 'grammY']) {
  test(name + ' dispatches /bitpont and ignores commands for another bot', async () => {
    const bot = name === 'Telegraf' ? new Telegraf('1234:local') : new Bot('1234:local', {botInfo:identity});
    if (name === 'Telegraf') bot.botInfo = identity;
    const replies = [];
    bot.use((ctx, next) => {
      ctx.reply = async (text, options) => { replies.push({ text, options }); };
      return next();
    });
    createBitpontBot(noNetwork).installTelegram(bot);
    let id = 0;
    for (const [command, args] of [['/bitpont@otherbot', market], ['/bitpont@testbot', market],
      ['/bitpont', 'usdc solana'], ['/bitpont', 'usdc base'], ['/bitpont@testbot', 'usdc base polygon'],
      ['/bitpont', 'usdc base avalanche'], ['/bitpont', 'usdc base optimism'], ['/bitpont', 'usdc'],
      ['/bitpont', 'usdc solana polygon'], ['/bitpont@testbot', 'usdc solana bnb-usdt'],
      ['/bitpont', 'usdc solana solana-usdt'], ['/bitpont', 'usdc solana usdt']]) {
      const sender = {id: 42, is_bot: false, first_name: 'Trader'};
      await bot.handleUpdate({update_id:++id, message:{
        message_id:id, chat:{type:'private', id:sender.id}, from:sender, date:Math.floor(Date.now()/1000),
        text:command + ' ' + args, entities:[{type:'bot_command',offset:0,length:command.length}]
      }});
    }
    assert.equal(replies.length, 11);
    assert.match(replies[0].text, /Pair link only/);
    assert.equal(replies[0].options.reply_markup.inline_keyboard[0][0].url, destination);
    const buttons = replies[1].options.reply_markup.inline_keyboard.flat();
    assert.ok(buttons.some(b => b.url === 'https://www.bitpont.com/bridge/evm-56/usdt/solana/usdc/'));
    assert.ok(buttons.some(b => b.url === 'https://www.bitpont.com/swap/usdt/usdc/'));
    assert.equal(new Set(buttons.map(b => b.url)).size, 10);
    const expected = [
      '/bridge/polygon/usdc/solana/usdc/#sourceToken',
      '/bridge/evm-56/usdt/solana/usdc/#sourceToken',
      '/swap/usdt/usdc/#swap-workspace'
    ];
    for (const [i,path] of expected.entries()) {
      const selected = replies[7 + i].options.reply_markup.inline_keyboard.flat();
      assert.deepEqual(selected.map(b => b.url), ['https://www.bitpont.com' + path]);
    }
    assert.equal(replies[10].options.reply_markup, undefined);
    const { routes } = await import('../core/routes.mjs');
    const destinations = new Set(routes.filter(r => r.to.symbol === 'USDC').map(r => r.to.network));
    for (const network of destinations) assert.ok(replies[6].text.includes(network));
    assert.equal(replies[6].options.reply_markup, undefined);
    const base = replies[2].options.reply_markup.inline_keyboard.flat();
    assert.equal(base.length, 9);
    assert.ok(base.some(b => b.url === 'https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace'));
    assert.equal(new Set(base.map(b => b.url)).size, base.length);
    for (const [i, source] of ['polygon', 'avalanche', 'optimism'].entries()) {
      const buttons = replies[3 + i].options.reply_markup.inline_keyboard.flat();
      const url = 'https://www.bitpont.com/bridge/' + source + '/usdc/base/usdc/#sourceToken';
      assert.deepEqual(buttons.map(b => b.url), [url]);
      assert.ok(base.some(b => b.url === url));
    }
  });
}

test('discord.js serializes the slash command and link component', async () => {
  const cmd = ApplicationCommandManager.transformCommand(discordCommand);
  assert.equal(cmd.options[0].autocomplete, true);
  assert.equal(cmd.options[0].choices, undefined);
  const full = ApplicationCommandManager.transformCommand(discordMarketCommand);
  assert.equal(full.options[0].max_length, 800);
  assert.ok(!full.options[0].autocomplete);
  assert.equal(cmd.options[1].type, 3);
  assert.equal(cmd.options[1].max_length, 97);
  let link;
  await createBitpontBot(noNetwork).handleDiscord({
    commandName: cmd.name, user: {id:'12345'}, context: InteractionContextType.BotDM,
    isChatInputCommand: () => true, inGuild: () => false,
    options:{getString: key => key === 'market' ? market : null, getInteger: () => null},
    deferReply: async ({flags}) => assert.equal(flags, MessageFlags.Ephemeral),
    editReply: async ({components}) => { link = ActionRowBuilder.from(components[0]).toJSON().components[0]; }
  });
  assert.equal(link.url, destination);
  assert.equal(link.style, ButtonStyle.Link);
});

test('discord.js focused market finds a bridge beyond the initial suggestions', async () => {
  const options = new CommandInteractionOptionResolver(null, [{
    type: ApplicationCommandOptionType.String, name:'market', value:'Avalanche to Base', focused:true
  }]);
  let results;
  const handled = await createBitpontBot(noNetwork).handleDiscord({
    commandName:discordCommand.name, user:{id:'12345'}, isAutocomplete:() => true, options,
    respond:async choices => { results = choices; }
  });
  assert.equal(handled, true);
  assert.equal(results[0].value, 'bridge-avalanche-usdc-base-usdc');
  assert.ok(results.length <= 25);
});
