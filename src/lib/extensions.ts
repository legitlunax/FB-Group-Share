import zlib from 'node:zlib';
import { buildChromeExtensionFiles } from './chromeExtensionBuilder.ts';

export interface ArchiveEntry {
  name: string;
  content: string | Uint8Array;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Builds a standard PKZIP archive (STORE method) with zero external dependencies.
 */
export function buildZipArchive(entries: ArchiveEntry[]): Buffer {
  const encoder = new TextEncoder();
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const dataBytes =
      typeof entry.content === 'string'
        ? encoder.encode(entry.content)
        : entry.content;
    const checksum = crc32(dataBytes);
    const size = dataBytes.length;

    // Local file header (30 bytes + filename)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // signature
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 flag
    localHeader.writeUInt16LE(0, 8); // compression method: STORE
    localHeader.writeUInt16LE(0, 10); // mod time
    localHeader.writeUInt16LE(0x5421, 12); // mod date
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(size, 18);
    localHeader.writeUInt32LE(size, 22);
    localHeader.writeUInt16LE(nameBytes.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra len

    const nameBuf = Buffer.from(nameBytes);
    const dataBuf = Buffer.from(dataBytes);
    localParts.push(localHeader, nameBuf, dataBuf);

    // Central directory header (46 bytes + filename)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // signature
    centralHeader.writeUInt16LE(20, 4); // version made by
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 flag
    centralHeader.writeUInt16LE(0, 10); // compression method: STORE
    centralHeader.writeUInt16LE(0, 12); // mod time
    centralHeader.writeUInt16LE(0x5421, 14); // mod date
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(size, 20);
    centralHeader.writeUInt32LE(size, 24);
    centralHeader.writeUInt16LE(nameBytes.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra len
    centralHeader.writeUInt16LE(0, 32); // comment len
    centralHeader.writeUInt16LE(0, 34); // disk start
    centralHeader.writeUInt16LE(0, 36); // internal attrs
    centralHeader.writeUInt32LE(0, 38); // external attrs
    centralHeader.writeUInt32LE(offset, 42); // relative offset of local header

    centralParts.push(centralHeader, nameBuf);
    offset += 30 + nameBuf.length + dataBuf.length;
  }

  const centralDirectory = Buffer.concat(centralParts);
  const endRecord = Buffer.alloc(22);
  endRecord.writeUInt32LE(0x06054b50, 0); // EOCD signature
  endRecord.writeUInt16LE(0, 4); // disk number
  endRecord.writeUInt16LE(0, 6); // central dir start disk
  endRecord.writeUInt16LE(entries.length, 8);
  endRecord.writeUInt16LE(entries.length, 10);
  endRecord.writeUInt32LE(centralDirectory.length, 12);
  endRecord.writeUInt32LE(offset, 16);
  endRecord.writeUInt16LE(0, 20); // comment length

  return Buffer.concat([...localParts, centralDirectory, endRecord]);
}

function normalizeServerOrigin(appUrl: string): string {
  return appUrl.trim().replace(/\/+$/, '') || 'http://localhost:3000';
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

/**
 * Generates a crisp rounded-square RGBA PNG icon (#2563EB background + white relay glyph).
 */
export function generatePngIcon(size: number): Uint8Array {
  const rowBytes = 1 + size * 4;
  const raw = Buffer.alloc(rowBytes * size);
  const radius = size * 0.22;

  for (let y = 0; y < size; y += 1) {
    const rowOffset = y * rowBytes;
    raw[rowOffset] = 0; // filter: None

    for (let x = 0; x < size; x += 1) {
      const px = rowOffset + 1 + x * 4;
      // Check rounded rectangle corners
      const dx = Math.max(radius - x - 0.5, 0, x + 0.5 - (size - radius));
      const dy = Math.max(radius - y - 0.5, 0, y + 0.5 - (size - radius));
      const insideRounded = dx * dx + dy * dy <= radius * radius;

      if (!insideRounded) {
        raw[px] = 0;
        raw[px + 1] = 0;
        raw[px + 2] = 0;
        raw[px + 3] = 0;
        continue;
      }

      // Draw crisp white geometric relay node + arrow inside icon
      const nx = (x + 0.5) / size;
      const ny = (y + 0.5) / size;
      const inBar =
        (nx >= 0.26 && nx <= 0.74 && ny >= 0.45 && ny <= 0.55) ||
        (nx >= 0.45 && nx <= 0.55 && ny >= 0.26 && ny <= 0.74);
      const distCenter = Math.hypot(nx - 0.5, ny - 0.5);
      const inRing = distCenter >= 0.23 && distCenter <= 0.31;

      if (inBar || inRing) {
        raw[px] = 255;
        raw[px + 1] = 255;
        raw[px + 2] = 255;
        raw[px + 3] = 255;
      } else {
        raw[px] = 37; // #2563EB
        raw[px + 1] = 99;
        raw[px + 2] = 235;
        raw[px + 3] = 255;
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw);
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * Generates a 440x280 Gaming Blue promotional tile PNG required by the Chrome Web Store listing.
 */
export function generatePromoPng440x280(): Uint8Array {
  const width = 440;
  const height = 280;
  const rowBytes = 1 + width * 4;
  const raw = Buffer.alloc(rowBytes * height);

  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * rowBytes;
    raw[rowOffset] = 0;
    const ny = y / height;

    for (let x = 0; x < width; x += 1) {
      const px = rowOffset + 1 + x * 4;
      const nx = x / width;

      // Radial Gaming Blue spotlight over deep midnight navy canvas
      const glow = Math.max(0, 1 - Math.hypot((nx - 0.34) * 1.35, ny - 0.45) * 1.45);
      let r = Math.round(6 + glow * 34);
      let g = Math.round(11 + glow * 88);
      let b = Math.round(22 + glow * 195);

      // Left emblem badge (104x104 rounded square centered around x=110, y=140)
      const bx = x - 58;
      const by = y - 88;
      if (bx >= 0 && bx < 104 && by >= 0 && by < 104) {
        const rad = 22;
        const dx = Math.max(rad - bx - 0.5, 0, bx + 0.5 - (104 - rad));
        const dy = Math.max(rad - by - 0.5, 0, by + 0.5 - (104 - rad));
        if (dx * dx + dy * dy <= rad * rad) {
          const enx = (bx + 0.5) / 104;
          const eny = (by + 0.5) / 104;
          const distCenter = Math.hypot(enx - 0.5, eny - 0.5);
          const inPlus =
            (enx >= 0.27 && enx <= 0.73 && eny >= 0.45 && eny <= 0.55) ||
            (enx >= 0.45 && enx <= 0.55 && eny >= 0.27 && eny <= 0.73);
          const inRing = distCenter >= 0.24 && distCenter <= 0.32;
          if (inPlus || inRing) {
            r = 255;
            g = 255;
            b = 255;
          } else {
            r = 37;
            g = 99;
            b = 235;
          }
        }
      }

      // Right stylized UI queue card (x: 192..392, y: 58..222)
      const cx = x - 192;
      const cy = y - 58;
      if (cx >= 0 && cx < 200 && cy >= 0 && cy < 164) {
        const isBorder = cx < 2 || cx >= 198 || cy < 2 || cy >= 162;
        if (isBorder) {
          r = 38;
          g = 72;
          b = 136;
        } else {
          r = 13;
          g = 22;
          b = 41;
          // Header bar inside card
          if (cx >= 16 && cx <= 130 && cy >= 20 && cy <= 30) {
            r = 226;
            g = 232;
            b = 240;
          } else if (cx >= 16 && cx <= 96 && cy >= 40 && cy <= 46) {
            r = 56;
            g = 189;
            b = 248;
          } else if (cx >= 16 && cx <= 184 && cy >= 62 && cy <= 94) {
            // Queue row 1
            r = 17;
            g = 34;
            b = 64;
            if (cx >= 26 && cx <= 122 && cy >= 73 && cy <= 83) {
              r = 96;
              g = 165;
              b = 250;
            }
          } else if (cx >= 16 && cx <= 184 && cy >= 104 && cy <= 136) {
            // Queue row 2
            r = 17;
            g = 34;
            b = 64;
            if (cx >= 26 && cx <= 146 && cy >= 115 && cy <= 125) {
              r = 59;
              g = 130;
              b = 246;
            }
          }
        }
      }

      raw[px] = Math.min(255, r);
      raw[px + 1] = Math.min(255, g);
      raw[px + 2] = Math.min(255, b);
      raw[px + 3] = 255;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw);
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * Generates a complete Manifest V3 Chrome Extension package (standalone + FB Group Share sync).
 */
export function generateChromeExtensionFiles(appUrl: string): ArchiveEntry[] {
  const serverUrl = normalizeServerOrigin(appUrl);
  return buildChromeExtensionFiles(serverUrl, {
    icon16: generatePngIcon(16),
    icon48: generatePngIcon(48),
    icon128: generatePngIcon(128),
  });
}

/**
 * Generates a single-file PHP bridge for XAMPP (htdocs/fb-group-share/index.php).
 * Polls FB Group Share /api/runner/due outbound via cURL and confirms via /api/runner/ack.
 */
export function generateXamppPhpFile(appUrl: string): string {
  const serverUrl = normalizeServerOrigin(appUrl);

  return `<?php
/**
 * FB Group Share Local XAMPP Bridge
 * Save as: C:\\xampp\\htdocs\\fb-group-share\\index.php
 * Open:    http://localhost/fb-group-share/
 */
session_start();

$DEFAULT_SERVER_URL = ${JSON.stringify(serverUrl)};
$configFile = __DIR__ . '/fb_group_share_config.json';

if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['save_server'])) {
    $newUrl = rtrim(trim($_POST['server_url'] ?? ''), '/');
    if ($newUrl !== '') {
        file_put_contents($configFile, json_encode(['serverUrl' => $newUrl], JSON_PRETTY_PRINT));
    }
    header('Location: ' . $_SERVER['PHP_SELF']);
    exit;
}

$serverUrl = $DEFAULT_SERVER_URL;
if (file_exists($configFile)) {
    $cfg = json_decode((string)file_get_contents($configFile), true);
    if (!empty($cfg['serverUrl'])) {
        $serverUrl = rtrim($cfg['serverUrl'], '/');
    }
}

function httpRequestJson(string $url, string $method = 'GET', ?array $payload = null): array {
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
        curl_setopt($ch, CURLOPT_TIMEOUT, 12);
        if ($method === 'POST') {
            curl_setopt($ch, CURLOPT_POST, true);
            curl_setopt($ch, CURLOPT_HTTPHEADER, ['Content-Type: application/json']);
            curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($payload ?? []));
        }
        $raw = curl_exec($ch);
        $err = curl_error($ch);
        $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        if ($raw === false) {
            return ['ok' => false, 'error' => $err ?: 'cURL request failed'];
        }
        $decoded = json_decode($raw, true);
        return ['ok' => $code >= 200 && $code < 300, 'status' => $code, 'data' => $decoded];
    }

    $opts = [
        'http' => [
            'method' => $method,
            'header' => "Content-Type: application/json\\r\\n",
            'timeout' => 12,
        ],
    ];
    if ($method === 'POST') {
        $opts['http']['content'] = json_encode($payload ?? []);
    }
    $raw = @file_get_contents($url, false, stream_context_create($opts));
    if ($raw === false) {
        return ['ok' => false, 'error' => 'HTTP request failed (enable php_curl in php.ini)'];
    }
    return ['ok' => true, 'status' => 200, 'data' => json_decode($raw, true)];
}

$flash = '';
if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['ack_post'])) {
    $ackRes = httpRequestJson($serverUrl . '/api/runner/ack', 'POST', [
        'postId' => (string)($_POST['post_id'] ?? ''),
        'groupId' => (string)($_POST['group_id'] ?? ''),
        'ok' => true,
        'detail' => 'Posted from local XAMPP bridge',
    ]);
    $flash = !empty($ackRes['ok'])
        ? 'Marked as posted and recorded in FB Group Share Delivery Logs.'
        : ('Failed to acknowledge: ' . ($ackRes['error'] ?? 'HTTP error'));
}

$dueRes = httpRequestJson($serverUrl . '/api/runner/due', 'GET');
$jobs = (!empty($dueRes['ok']) && isset($dueRes['data']['jobs']) && is_array($dueRes['data']['jobs']))
    ? $dueRes['data']['jobs']
    : [];
?>
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>FB Group Share Local XAMPP Bridge</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #060b16; color: #f1f5f9; margin: 0; padding: 24px; }
    .wrap { max-width: 820px; margin: 0 auto; }
    .card { background: #0d1629; border: 1px solid #1e345d; border-radius: 12px; padding: 20px; margin-bottom: 16px; }
    h1 { font-size: 20px; margin: 0 0 6px; color: #ffffff; }
    p.sub { color: #94a3b8; font-size: 14px; margin: 0 0 16px; }
    .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
    input[type="url"] { flex: 1; min-width: 240px; padding: 9px 12px; border: 1px solid #1e345d; border-radius: 8px; font-size: 13px; background: #081020; color: #f1f5f9; }
    button, a.btn { display: inline-flex; align-items: center; gap: 6px; padding: 8px 14px; border-radius: 8px; font-size: 13px; font-weight: 600; text-decoration: none; cursor: pointer; border: 1px solid #253e6e; background: #111e38; color: #e2e8f0; }
    button.primary, a.btn.primary { background: #2563eb; border-color: #3b82f6; color: #fff; }
    .msg { background: #081020; border: 1px solid #1e345d; border-radius: 8px; padding: 12px; white-space: pre-wrap; font-size: 14px; margin: 12px 0; color: #e2e8f0; }
    .flash { background: rgba(16, 185, 129, 0.12); border: 1px solid rgba(52, 211, 153, 0.35); color: #6ee7b7; padding: 12px; border-radius: 8px; margin-bottom: 16px; font-size: 13px; }
    .err { background: rgba(244, 63, 94, 0.12); border: 1px solid rgba(251, 113, 133, 0.35); color: #fda4af; padding: 12px; border-radius: 8px; margin-bottom: 16px; font-size: 13px; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <h1>FB Group Share Local XAMPP Bridge</h1>
      <p class="sub">Pulls due Facebook Group posts from FB Group Share without needing any webhook URL or ngrok.</p>
      <form method="post" class="row">
        <input type="url" name="server_url" value="<?= htmlspecialchars($serverUrl, ENT_QUOTES, 'UTF-8') ?>" required />
        <button type="submit" name="save_server" value="1">Save Server URL</button>
        <a class="btn" href="<?= htmlspecialchars($_SERVER['PHP_SELF'], ENT_QUOTES, 'UTF-8') ?>">Refresh Queue</a>
      </form>
    </div>

    <?php if ($flash !== ''): ?>
      <div class="flash"><?= htmlspecialchars($flash, ENT_QUOTES, 'UTF-8') ?></div>
    <?php endif; ?>

    <?php if (empty($dueRes['ok'])): ?>
      <div class="err">Connection issue: <?= htmlspecialchars((string)($dueRes['error'] ?? 'Unable to reach FB Group Share'), ENT_QUOTES, 'UTF-8') ?></div>
    <?php endif; ?>

    <?php if (count($jobs) === 0): ?>
      <div class="card">
        <strong>No due posts waiting in queue.</strong>
        <p class="sub" style="margin-top:6px;margin-bottom:0;">In FB Group Share, set your group's Delivery Channel to <em>Local PC Runner / Assisted (No Webhook URL)</em> and schedule a post for now or earlier.</p>
      </div>
    <?php else: ?>
      <?php foreach ($jobs as $idx => $job): ?>
        <?php
          $fullText = $job['renderedMessage'] . (!empty($job['linkUrl']) ? "\\n\\n" . $job['linkUrl'] : '');
        ?>
        <div class="card">
          <div class="row" style="justify-content:space-between;">
            <div>
              <strong><?= htmlspecialchars((string)$job['groupName'], ENT_QUOTES, 'UTF-8') ?></strong>
              <div style="font-size:12px;color:#94a3b8;"><?= htmlspecialchars((string)$job['postTitle'], ENT_QUOTES, 'UTF-8') ?></div>
            </div>
            <div class="row">
              <button type="button" onclick="copyJob(<?= (int)$idx ?>)">Copy Text</button>
              <a class="btn primary" href="<?= htmlspecialchars((string)$job['groupUrl'], ENT_QUOTES, 'UTF-8') ?>" target="_blank" rel="noreferrer">Open Facebook Group</a>
              <form method="post" style="margin:0;">
                <input type="hidden" name="post_id" value="<?= htmlspecialchars((string)$job['postId'], ENT_QUOTES, 'UTF-8') ?>" />
                <input type="hidden" name="group_id" value="<?= htmlspecialchars((string)$job['groupId'], ENT_QUOTES, 'UTF-8') ?>" />
                <button type="submit" name="ack_post" value="1">Mark Posted</button>
              </form>
            </div>
          </div>
          <div id="job-msg-<?= (int)$idx ?>" class="msg"><?= htmlspecialchars($fullText, ENT_QUOTES, 'UTF-8') ?></div>
        </div>
      <?php endforeach; ?>
    <?php endif; ?>
  </div>
  <script>
    function copyJob(idx) {
      const el = document.getElementById('job-msg-' + idx);
      if (el) navigator.clipboard.writeText(el.innerText);
    }
  </script>
</body>
</html>
`;
}
