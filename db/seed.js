// Demo data for AccsPoint. Safe to run on an empty database only.
'use strict';
const bcrypt = require('bcryptjs');

function iso(d) { return d.toISOString(); }
function ago(days, hours = 0, mins = 0) {
  return iso(new Date(Date.now() - ((days * 24 + hours) * 60 + mins) * 60000));
}
function ahead(hours, mins = 0) {
  return iso(new Date(Date.now() + (hours * 60 + mins) * 60000));
}

async function seedDatabase(db) {
  const now = iso(new Date());
  const adminPass = process.env.ADMIN_PASSWORD || 'Admin!2026';
  const demoPass = process.env.DEMO_PASSWORD || 'Demo!2026';
  const adminHash = bcrypt.hashSync(adminPass, 10);
  const demoHash = bcrypt.hashSync(demoPass, 10);
  const randHash = bcrypt.hashSync(require('crypto').randomBytes(18).toString('hex'), 10);

  await db.transaction(async () => {
    // ---------- Settings ----------
    const set = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value');
    const settings = {
      site_name: 'AccsPoint',
      support_email: 'support@accspoint.io',
      support_telegram: 'https://t.me/accspoint_support',
      ga4_id: 'G-AP982341KL',
      gtm_id: '',
      meta_pixel_id: '',
      trc20_fallback_address: 'TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE',
      bep20_fallback_address: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F',
      min_deposit_cents: '100',
      require_manual_approval: '1',
      google_client_id: process.env.GOOGLE_CLIENT_ID || '',
      page_about: 'AccsPoint is a digital goods marketplace built for fast delivery, simple wallet top-ups, and reliable support. Every license key and subscription is verified before it enters our inventory, and orders are delivered instantly after wallet checkout.\n\nWe focus on three things: genuine products at fair prices, transparent crypto-only deposits, and support that actually replies. Browse categories, check live stock, and pay from your wallet — your keys appear immediately in your dashboard.',
      page_contact: 'Reach us 24/7 via the Support Console, Telegram (@accspoint_support), or support@accspoint.io. Registered users can open a ticket from the dashboard messenger; guests can use the form on this page.',
      page_contact_is_code: '0',
      page_contact_image: '',
      page_terms: 'Digital items are delivered immediately after wallet checkout and cannot be returned once the key or account credentials have been revealed.\n\nWarranty applies per product listing. If a key or account fails on first login inside its warranty window, open a ticket with your order code for a replacement. Wallet deposits are credited after on-chain verification; submitted transaction IDs must be unique and valid.',
      page_privacy: 'We store only what is needed to deliver orders and protect your account: your name, email, hashed password, order history, wallet balances, deposits and support messages.\n\nWe never sell personal data. Session cookies are HttpOnly and used strictly for authentication. Crypto deposits are recorded with their public transaction hash to prevent duplicate claims.'
    };
    for (const [k, v] of Object.entries(settings)) await set.run(k, v);

    // ---------- Users ----------
    const insUser = db.prepare('INSERT INTO users (name, username, email, password_hash, role, provider, status, muted, balance_cents, two_factor, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
    const adminId = (await insUser.run('Admin', 'admin', 'admin@accspoint.io', adminHash, 'SUPER_ADMIN', 'EMAIL', 'ACTIVE', 0, 0, 0, ago(60), now)).lastInsertRowid;
    const demoId = (await insUser.run('Alex Rivera', 'alex_rivera', 'demo@accspoint.io', demoHash, 'BUYER', 'EMAIL', 'ACTIVE', 0, 14550, 0, ago(40), now)).lastInsertRowid;
    const mayaId = (await insUser.run('Maya Chen', 'maya_chen', 'maya@studio.dev', randHash, 'BUYER', 'GOOGLE', 'ACTIVE', 0, 6200, 0, ago(18), now)).lastInsertRowid;
    await insUser.run('Rafiul Islam', 'rafi_islam', 'rafi@newbuyer.com', demoHash, 'BUYER', 'EMAIL', 'PENDING', 0, 0, 0, ago(1, 3), now);

    // ---------- Categories & subcategories ----------
    const insCat = db.prepare('INSERT INTO categories (name, slug, sort_order, created_at) VALUES (?,?,?,?)');
    const insSub = db.prepare('INSERT INTO subcategories (category_id, name, slug, sort_order, created_at) VALUES (?,?,?,?,?)');
    const tax = {
      'Software Keys': ['Windows', 'Office', 'Antivirus'],
      'Subscriptions': ['Creative', 'Productivity', 'Streaming'],
      'Developer Tools': ['IDEs', 'Cloud Credits'],
      'VPN & Privacy': ['Annual Plans', 'Monthly Plans']
    };
    const catIds = {}, subIds = {};
    let co = 0;
    for (const [name, subs] of Object.entries(tax)) {
      const slug = name.toLowerCase().replace(/&/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const cid = (await insCat.run(name, slug, co++, now)).lastInsertRowid;
      catIds[name] = cid; subIds[name] = {};
      let so = 0;
      for (const sub of subs) {
        const ss = sub.toLowerCase().replace(/[^a-z0-9]+/g, '-');
        subIds[name][sub] = (await insSub.run(cid, sub, ss, so++, now)).lastInsertRowid;
      }
    }

    // ---------- Products & keys ----------
    const insProd = db.prepare('INSERT INTO products (category_id, subcategory_id, name, slug, emoji, image_url, price_cents, discount_percent, short_desc, full_desc, desc_is_code, format, warranty, region, delivery, is_instant, is_pinned, is_featured, is_active, sort_order, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
    const insKey = db.prepare('INSERT INTO product_keys (product_id, value, status, created_at, updated_at) VALUES (?,?,?,?,?)');
    const prods = [
      { name: 'Windows 11 Pro Retail Activation Key (Global 32/64-bit)', slug: 'windows-11-pro-retail', category: 'Software Keys', sub: 'Windows', emoji: '🪟', price: 1299, discount: 20, pinned: 1, featured: 1,
        short: 'Genuine lifetime retail activation key delivered instantly after checkout. Works for fresh install and upgrade with 30-day replacement guarantee.',
        full: 'Genuine Windows 11 Pro Retail Activation Key for one PC.\n\n• Lifetime retail license tied to your Microsoft account\n• Works for fresh installations and upgrades from Windows 10\n• Supports both 32-bit and 64-bit systems, all languages\n• Instant delivery after wallet checkout\n• 30-day replacement warranty\n\nAfter purchase, open Settings → System → Activation → Change product key and paste the key. If the key does not activate on first try, open a support ticket with your order code.',
        format: 'KEY', warranty: '30 Days', region: 'Global', delivery: 'Instant', keys: ['W269N-WFGWX-YVC9B-4J6C9-T83GX', 'MH37W-N47XK-V7XM9-C7227-GCQG9', 'VK7JG-NPHTM-C97JM-9MPGT-3V66T', 'HOLD::8N67H-M3CY9-QT7C4-2TR7M-TXYCV'] },
      { name: 'Adobe Creative Cloud All Apps — 1 Month Private Account', slug: 'adobe-cc-all-apps-1m', category: 'Subscriptions', sub: 'Creative', emoji: '🎨', price: 1850, discount: 15, pinned: 0, featured: 1,
        short: 'Access Photoshop, Premiere Pro, Illustrator, After Effects and 20+ apps on up to 2 devices with cloud storage.',
        full: 'Private Adobe Creative Cloud All Apps account for 1 month.\n\n• Photoshop, Illustrator, Premiere Pro, After Effects, Acrobat Pro and 20+ more apps\n• 100 GB cloud storage included\n• Works on Windows and macOS, up to 2 devices\n• Delivered as email + password credentials\n• 30-day replacement warranty\n\nDo not change the account email or password. If you need to change the password, contact support first.',
        format: 'email:pass', warranty: '30 Days', region: 'Global', delivery: 'Instant', keys: ['UNSOLD::cc_01@accspoint.demo:Ad0b3!11', 'UNSOLD::cc_02@accspoint.demo:Ad0b3!22', 'SOLD::cc_03@accspoint.demo:Ad0b3!33'] },
      { name: 'JetBrains All Products Pack (1 Year License)', slug: 'jetbrains-all-products-1y', category: 'Developer Tools', sub: 'IDEs', emoji: '⚡', price: 2900, discount: 0, pinned: 0, featured: 0,
        short: 'IntelliJ IDEA, WebStorm, PyCharm, GoLand, Rider and DataGrip annual commercial license.',
        full: 'JetBrains All Products Pack — 1 year commercial subscription.\n\n• Every JetBrains IDE: IntelliJ IDEA Ultimate, WebStorm, PyCharm Professional, GoLand, Rider, DataGrip, CLion, PhpStorm and more\n• Includes AI Assistant quota and Toolbox App access\n• Delivered as JetBrains account credentials with license attached\n• 90-day replacement warranty\n\nSign in to your JetBrains account using the delivered credentials and download any IDE via JetBrains Toolbox.',
        format: 'email:pass:license', warranty: '90 Days', region: 'Global', delivery: 'Instant', keys: ['UNSOLD::dev01@accspoint.demo:Jb!91:JB-ALL-9921', 'UNSOLD::dev02@accspoint.demo:Jb!92:JB-ALL-9922'] },
      { name: 'Canva Pro Annual Seat (Brand Kit & Magic Resize)', slug: 'canva-pro-team-invite', category: 'Subscriptions', sub: 'Creative', emoji: '✨', price: 749, discount: 0, pinned: 0, featured: 0,
        short: 'Instant invite link to join a verified annual Canva Pro workspace with premium stock photos and templates.',
        full: 'Canva Pro annual seat delivered as an invite link.\n\n• All Pro features: Magic Resize, Brand Kit, Background Remover and premium templates\n• 1 TB cloud storage and premium stock photos, videos and audio\n• Joins a verified team workspace for 12 months\n• 30-day replacement warranty\n\nOpen the invite link, sign in with your own email and accept the invitation. Keep the workspace email private.',
        format: 'invite:email', warranty: '30 Days', region: 'Global', delivery: 'Instant', keys: ['UNSOLD::https://canva.com/inv/a1:b1@mail.com', 'UNSOLD::https://canva.com/inv/a2:b2@mail.com', 'UNSOLD::https://canva.com/inv/a3:b3@mail.com'] },
      { name: 'Proton VPN Plus (6 Months, 10 Devices)', slug: 'proton-vpn-plus-6m', category: 'VPN & Privacy', sub: 'Monthly Plans', emoji: '🛡️', price: 1500, discount: 0, pinned: 0, featured: 0,
        short: 'Fast encrypted servers across 100+ countries with NetShield ad-blocker and Secure Core routing.',
        full: 'Proton VPN Plus for 6 months on up to 10 devices.\n\n• 100+ countries, 10 Gbps servers and P2P support\n• NetShield ad/tracker/malware blocker, Secure Core and Tor over VPN\n• Works on Windows, macOS, Linux, iOS, Android and routers\n• Delivered as UID + email + password\n• 30-day replacement warranty\n\nLog in with the provided UID and credentials. Do not enable two-step verification or change account recovery details.',
        format: 'uid:email:pass', warranty: '30 Days', region: 'Global', delivery: 'Instant', keys: ['UNSOLD::PV101:pv01@accspoint.demo:Pr0t0n!1', 'UNSOLD::PV102:pv02@accspoint.demo:Pr0t0n!2'] },
      { name: 'Microsoft Office 2024 Pro Plus LTSC Key', slug: 'office-2024-ltsc-key', category: 'Software Keys', sub: 'Office', emoji: '📄', price: 1600, discount: 0, pinned: 0, featured: 0,
        short: 'Permanent one-time volume activation key for Word, Excel, PowerPoint, Outlook and Access on Windows PC.',
        full: 'Microsoft Office 2024 Pro Plus LTSC permanent activation key.\n\n• One-time activation, no subscription required\n• Includes Word, Excel, PowerPoint, Outlook, Access and Publisher\n• Works on Windows 10 and Windows 11 (64-bit)\n• Delivered instantly as a retail-style key\n• Lifetime warranty\n\nInstall Office 2024 Pro Plus LTSC, then go to File → Account → Change Product Key and activate online.',
        format: 'KEY', warranty: 'Lifetime', region: 'Global', delivery: 'Instant', keys: ['UNSOLD::OFF24-XJ91Q-88PLM-22KLP-90AA1', 'UNSOLD::OFF24-MK12W-77ZZN-11QRT-88BB2'] }
    ];
    const prodIds = [];
    for (let i = 0; i < prods.length; i++) {
      const p = prods[i];
      const pid = (await insProd.run(catIds[p.category], subIds[p.category][p.sub], p.name, p.slug, p.emoji, '', p.price, p.discount, p.short, p.full, 0, p.format, p.warranty, p.region, p.delivery, 1, p.pinned, p.featured, 1, i, now, now)).lastInsertRowid;
      prodIds.push(pid);
      for (const raw of p.keys) {
        let status = 'UNSOLD', value = raw;
        const m = /^(UNSOLD|SOLD|HOLD)::([\s\S]+)$/.exec(raw);
        if (m) { status = m[1]; value = m[2]; }
        await insKey.run(pid, value, status, now, now);
      }
    }

    // ---------- Special Deals (existing discounted listings promoted into the special deals section) ----------
    const insDeal = db.prepare('INSERT INTO special_deals (product_id, title, description, deal_price_cents, discount_badge, is_featured, sort_order, active, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)');
    let dealOrder = 0;
    for (let i = 0; i < prods.length; i++) {
      const p = prods[i];
      if (p.discount > 0) {
        const dealPrice = Math.round(p.price * (100 - p.discount) / 100);
        await insDeal.run(prodIds[i], '', '', dealPrice, '', p.featured ? 1 : 0, dealOrder++, 1, now, now);
      }
    }

    // ---------- Coupons ----------
    const insCoupon = db.prepare('INSERT INTO coupons (code, type, value, min_order_cents, max_uses, per_user_limit, max_discount_cents, used_count, active, expires_at, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
    await insCoupon.run('WELCOME10', 'PERCENT', 10, 500, 100, 1, 1500, 42, 1, null, ago(30));
    await insCoupon.run('FLAT5', 'FIXED', 5, 2500, 50, 2, 500, 18, 1, null, ago(20));

    // ---------- Demo order (uses the one SOLD Adobe key) ----------
    const soldKey = await db.prepare("SELECT id, value FROM product_keys WHERE product_id = ? AND status = 'SOLD' LIMIT 1").get(prodIds[1]);
    const orderId = (await db.prepare('INSERT INTO orders (order_code, user_id, product_id, product_name, product_slug, qty, unit_price_cents, subtotal_cents, discount_cents, total_cents, coupon_code, coupon_id, balance_before_cents, balance_after_cents, status, warranty_until, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run('ORD-9041', demoId, prodIds[1], 'Adobe Creative Cloud All Apps — 1 Month Private Account', 'adobe-cc-all-apps-1m', 1, 1573, 1573, 0, 1573, null, null, 16123, 14550, 'COMPLETED', ahead(720), ago(2, 4))).lastInsertRowid;
    await db.prepare("UPDATE product_keys SET order_id = ?, updated_at = ? WHERE id = ?").run(orderId, ago(2, 4), soldKey.id);
    await db.prepare('INSERT INTO order_keys (order_id, product_key_id, key_value, created_at) VALUES (?,?,?,?)').run(orderId, soldKey.id, soldKey.value, ago(2, 4));

    // ---------- Crypto wallets ----------
    const insWallet = db.prepare('INSERT INTO crypto_wallets (network, label, address, min_amount_cents, warning, active, sort_order, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)');
    const wallets = [
      ['BINANCE_ID', 'Binance Pay ID', '849201745', 100, 'Send only USDT via Binance Pay internal transfer.', 1],
      ['USDT_BEP20', 'USDT (BEP20 / BSC)', '0x71C95911E9a5D330f4D621842EC243EE1343292', 100, 'Only send USDT on BNB Smart Chain (BEP20).', 1],
      ['USDT_ERC20', 'USDT (ERC20 / Ethereum)', '0x71C95911E9a5D330f4D621842EC243EE1343292', 1000, 'Only send USDT on Ethereum Mainnet (ERC20).', 1],
      ['USDT_POS', 'USDT (Polygon PoS)', '0x71C95911E9a5D330f4D621842EC243EE1343292', 100, 'Only send USDT on Polygon PoS network.', 1],
      ['USDT_SOL', 'USDT (Solana)', '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU', 100, 'Only send SPL USDT on Solana network.', 1],
      ['USDT_TON', 'USDT (TON)', 'UQD2NmD_lH5f5u1Kj3KfGyTvhZSX0Eg6qp2a5IQUKXxOGzCi', 100, 'Only send USDT on TON network.', 1],
      ['USDT_TRC20', 'USDT (TRC20 / TRON)', 'TYASr5UV6HEcXatwdFQfmLVUqQQQMUxHLS', 100, 'Only send USDT on TRON (TRC20).', 1]
    ];
    for (let i = 0; i < wallets.length; i++) {
      const w = wallets[i];
      await insWallet.run(w[0], w[1], w[2], w[3], w[4], w[5], i, ago(40), now);
    }

    // ---------- Deposits ----------
    const insDep = db.prepare('INSERT INTO deposits (ref, user_id, network, wallet_address, amount_cents, tx_hash, status, admin_note, reviewed_by, reviewed_at, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
    await insDep.run('DEP-8821', demoId, 'USDT_TRC20', wallets[6][2], 5000, '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08', 'PENDING', null, null, null, ago(0, 3, 25));
    await insDep.run('DEP-8814', demoId, 'USDT_BEP20', wallets[1][2], 12000, '0xabc123456789def000123456789abcdef123456', 'APPROVED', 'Verified on BscScan', adminId, ago(3, 2, 5), ago(3, 4));

    // ---------- Auctions & bids ----------
    const insAuc = db.prepare('INSERT INTO auctions (code, title, category, description, emoji, starting_cents, current_cents, min_increment_cents, ends_at, status, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
    const insBid = db.prepare('INSERT INTO bids (auction_id, user_id, amount_cents, created_at) VALUES (?,?,?,?)');
    const a1 = (await insAuc.run('AUC-1', 'Ultimate Dev Suite Bundle (5x Licenses)', 'Developer Tools', 'Five premium developer licenses bundled: JetBrains All Products Pack, GitKraken Pro, Postman Pro, Sublime Merge and a $50 cloud credit voucher. Delivered instantly to the winning bidder.', '⚡', 4000, 5400, 200, ahead(13, 42), 'ACTIVE', ago(3))).lastInsertRowid;
    for (const [amt, uid, hrs] of [[4200, mayaId, 30], [4400, demoId, 26], [4600, mayaId, 20], [4800, demoId, 14], [5000, mayaId, 8], [5200, demoId, 4], [5400, demoId, 1]]) await insBid.run(a1, uid, amt, ago(0, hrs));
    const a2 = (await insAuc.run('AUC-2', 'Creator Studio Annual Pack', 'Subscriptions', 'A full year of creator tools: Canva Pro team seat, CapCut Pro annual code, 1-year stock media license and a private Notion template pack. All licenses delivered as separate keys.', '🎬', 3000, 4200, 200, ahead(27, 15), 'ACTIVE', ago(2))).lastInsertRowid;
    for (const [amt, uid, hrs] of [[3200, mayaId, 22], [3400, demoId, 17], [3600, mayaId, 11], [3800, mayaId, 6], [4200, mayaId, 2]]) await insBid.run(a2, uid, amt, ago(0, hrs));

    // ---------- Tickets ----------
    const insTkt = db.prepare('INSERT INTO tickets (ticket_code, user_id, email, type, status, subject, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)');
    const insMsg = db.prepare('INSERT INTO ticket_messages (ticket_id, sender_id, sender_name, role, body, read_by_admin, read_by_user, created_at) VALUES (?,?,?,?,?,?,?,?)');
    const t1 = (await insTkt.run('TKT-204', demoId, 'demo@accspoint.io', 'REGISTERED', 'PROCESSING', 'Confirm TRC20 deposit DEP-8821', ago(0, 3, 10), ago(0, 3, 5))).lastInsertRowid;
    await insMsg.run(t1, demoId, 'Alex Rivera', 'BUYER', 'Hi, I submitted TX hash for DEP-8821 ($50 TRC20). Could you check?', 1, 1, ago(0, 3, 10));
    await insMsg.run(t1, adminId, 'Support', 'ADMIN', 'Checking Tronscan confirmation now. We will credit your wallet as soon as the transfer is confirmed.', 1, 0, ago(0, 3, 5));
    const t2 = (await insTkt.run('TKT-205', null, 'guest_94@mail.com', 'GUEST', 'PROCESSING', 'Bulk Windows 11 keys discount', ago(0, 1, 50), ago(0, 1, 50))).lastInsertRowid;
    await insMsg.run(t2, null, 'Guest', 'GUEST', 'Do you offer discounts for 10+ keys?', 0, 1, ago(0, 1, 50));

    // ---------- Blog ----------
    const insBlog = db.prepare('INSERT INTO blog_posts (slug, title, author, cover_image, excerpt, body, body_is_code, show_date, published, published_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
    await insBlog.run('verify-crypto-networks-usdt', 'How to Verify Crypto Networks Before Sending USDT', 'AccsPoint Team', '', 'Match TRC20, BEP20, ERC20, Polygon, Solana, and TON networks accurately.',
      'Always double-check both the withdrawal network on your exchange and the deposit network selected in AccsPoint. Sending USDT-TRC20 to an ERC20 address cannot be reversed.\n\nStart by selecting the network in the Deposit wizard before opening your exchange. Copy the address with the copy button, then paste it into the withdrawal screen and compare the first and last five characters.\n\nEach network has its own minimum deposit and memo rules. Binance Pay ID transfers are internal and instant, while on-chain transfers require a transaction hash (TXID) before we can credit your wallet.\n\nIf a transfer is sent on the wrong network, it is usually unrecoverable. When in doubt, open a support ticket first — our team would rather confirm the network than see a deposit lost.',
      0, 1, 1, ago(6), ago(6), ago(6));
    await insBlog.run('warranty-and-replacement-policy', 'Warranty & Instant Replacement Policy', 'Support Team', '', 'How fast replacements work for keys and subscriptions.',
      'If any key or account fails on first login within its warranty window, open a ticket in the Support Console with your order ID for an immediate replacement.\n\nEvery product listing shows its own warranty period — from 30 days up to a lifetime warranty for Office LTSC keys. The warranty starts when your order is marked COMPLETED.\n\nReplacements are issued from the same product pool when stock is available. If the product is out of stock, support arranges a restock or a wallet refund at your choice.\n\nTo speed things up, include a screenshot of the activation or login error and the email address used on the account. Never share your AccsPoint password with anyone.',
      0, 0, 1, ago(10), ago(10), ago(10));

    // ---------- Notices & popup ----------
    const insNotice = db.prepare('INSERT INTO notices (key, enabled, text, image_url, link_url, bg_color, title, message, button_text, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)');
    await insNotice.run('top_bar', 1, 'Holiday Promo: Use code WELCOME10 for 10% off your first order — Tap to view deals', '', '#deals', '#c81e1e', '', '', '', now);
    await insNotice.run('community_popup', 1, '', '', 'https://t.me/accspoint_support', '#c81e1e', 'Join the AccsPoint Community', 'Get restock alerts, flash auction drops, and instant Telegram support directly from our team.', 'Join Telegram Channel', now);

    // ---------- Notifications ----------
    const insNotif = db.prepare('INSERT INTO notifications (user_id, type, title, body, link, is_read, created_at) VALUES (?,?,?,?,?,?,?)');
    await insNotif.run(demoId, 'ORDER', 'Order ORD-9041 delivered', 'Your keys for Adobe Creative Cloud All Apps — 1 Month Private Account are ready in Purchases & Keys.', '/dashboard?tab=purchases', 0, ago(2, 4));
    await insNotif.run(demoId, 'DEPOSIT', 'Deposit DEP-8814 approved', '$120.00 was credited to your wallet balance via USDT_BEP20.', '/dashboard?tab=deposits', 1, ago(3, 2));
    await insNotif.run(demoId, 'SUPPORT', 'Support replied to TKT-204', 'Checking Tronscan confirmation now.', '/dashboard?tab=overview', 0, ago(0, 3, 5));

    // ---------- Audit trail ----------
    const insAudit = db.prepare('INSERT INTO audit_logs (actor_id, actor_email, action, status, target, details, ip, created_at) VALUES (?,?,?,?,?,?,?,?)');
    await insAudit.run(demoId, 'demo@accspoint.io', 'LOGIN', 'SUCCESS', 'SESSION', JSON.stringify({ provider: 'EMAIL' }), '127.0.0.1', ago(0, 3, 30));
    await insAudit.run(demoId, 'demo@accspoint.io', 'DEPOSIT_SUBMIT', 'SUCCESS', 'DEP-8821', JSON.stringify({ network: 'USDT_TRC20', amount_cents: 5000 }), '127.0.0.1', ago(0, 3, 25));
    await insAudit.run(demoId, 'demo@accspoint.io', 'ORDER_COMPLETE', 'SUCCESS', 'ORD-9041', JSON.stringify({ total_cents: 1573, qty: 1 }), '127.0.0.1', ago(2, 4));
    await insAudit.run(adminId, 'admin@accspoint.io', 'DEPOSIT_APPROVE', 'SUCCESS', 'DEP-8814', JSON.stringify({ amount_cents: 12000, user_id: demoId }), '127.0.0.1', ago(3, 2, 5));
    await insAudit.run(adminId, 'admin@accspoint.io', 'SETTINGS_UPDATE', 'SUCCESS', 'SETTINGS', JSON.stringify({ keys: ['ga4_id', 'gtm_id', 'meta_pixel_id'] }), '127.0.0.1', ago(5));
    await insAudit.run(adminId, 'admin@accspoint.io', 'PRODUCT_UPDATE', 'SUCCESS', 'p1', JSON.stringify({ name: 'Windows 11 Pro Retail Activation Key (Global 32/64-bit)' }), '127.0.0.1', ago(6));
  })();
}

module.exports = { seedDatabase };
