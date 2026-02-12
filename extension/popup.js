let extractedData = null;

function formatBettingData(data) {
  if (!data || !data.players || data.players.length === 0) {
    return 'No betting data found';
  }

  let output = '';

  data.players.forEach((player, index) => {
    output += `${player.name}\n`;
    output += '─'.repeat(60) + '\n';

    player.bets.forEach(bet => {
      const betDisplay = `${bet.type} ${bet.threshold}`.padEnd(20);
      output += `  ${betDisplay} ${bet.odds.toFixed(2)}\n`;
    });

    if (index < data.players.length - 1) {
      output += '\n';
    }
  });

  return output;
}

document.addEventListener('DOMContentLoaded', () => {
  const extractBtn = document.getElementById('extractBtn');
  const copyBtn = document.getElementById('copyBtn');
  const output = document.getElementById('output');
  const status = document.getElementById('status');

  extractBtn.addEventListener('click', extractOdds);
  copyBtn.addEventListener('click', copyToClipboard);
});

async function extractOdds() {
  const extractBtn = document.getElementById('extractBtn');
  const copyBtn = document.getElementById('copyBtn');
  const output = document.getElementById('output');
  const status = document.getElementById('status');

  extractBtn.disabled = true;
  extractBtn.textContent = 'Extracting...';

  showStatus('Scrolling through page to load all content...', 'info');

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: scrollToLoadAll,
    });

    await new Promise(resolve => setTimeout(resolve, 1000));

    showStatus('Extracting betting data...', 'info');

    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: extractBettingData,
    });

    if (results && results[0] && results[0].result) {
      extractedData = results[0].result;

      if (extractedData.total_bets && extractedData.total_bets > 0) {
        output.textContent = formatBettingData(extractedData);
        copyBtn.disabled = false;
        showStatus(`Successfully extracted ${extractedData.total_bets} bets for ${extractedData.total_players} players!`, 'success');
      } else {
        output.textContent = 'No betting data found on this page';
        showStatus('No betting data found on this page', 'error');
      }
    } else {
      showStatus('Failed to extract data from page', 'error');
      output.textContent = '';
    }
  } catch (error) {
    showStatus('Error: ' + error.message, 'error');
    output.textContent = '';
    console.error('Extraction error:', error);
  } finally {
    extractBtn.disabled = false;
    extractBtn.textContent = 'Extract Odds';
  }
}

function scrollToLoadAll() {
  return new Promise((resolve) => {
    let totalHeight = 0;
    const distance = 500;
    const scrollDelay = 200;

    const timer = setInterval(() => {
      const scrollHeight = document.body.scrollHeight;
      window.scrollBy(0, distance);
      totalHeight += distance;

      if (totalHeight >= scrollHeight) {
        clearInterval(timer);
        window.scrollTo(0, 0);
        setTimeout(resolve, 500);
      }
    }, scrollDelay);
  });
}

function extractBettingData() {
  const players = [];
  const allBets = [];

  function extractText(element) {
    return element ? element.textContent.trim() : '';
  }

  function isValidOdds(odds) {
    return !isNaN(odds) && odds >= 1.01 && odds <= 50;
  }

  function isVisibleElement(element) {
    if (!element.offsetParent && element.offsetWidth === 0 && element.offsetHeight === 0) {
      return false;
    }
    const style = window.getComputedStyle(element);
    return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
  }

  function findPlayerName(element) {
    let current = element;
    let attempts = 0;

    while (current && attempts < 15) {
      const parent = current.parentElement;
      if (!parent) break;

      const textNodes = Array.from(parent.childNodes).filter(node =>
        node.nodeType === Node.TEXT_NODE && node.textContent.trim()
      );

      for (let node of textNodes) {
        const text = node.textContent.trim();
        if (text.length > 0 &&
            text.length < 30 &&
            !text.match(/\d+\.\d{2}/) &&
            !text.match(/^(Over|Under|Map|Total|Match)/i)) {
          return text;
        }
      }

      const possibleHeaders = parent.querySelectorAll('div, span, p, h1, h2, h3, h4, h5, h6');
      for (let header of possibleHeaders) {
        const headerText = extractText(header);
        const hasOdds = headerText.match(/\d+\.\d{2}/);
        const isOverUnder = headerText.match(/^(Over|Under)/i);

        if (!hasOdds &&
            !isOverUnder &&
            headerText.length > 0 &&
            headerText.length < 30 &&
            headerText.match(/^[a-zA-Z0-9]+$/)) {

          const rect = header.getBoundingClientRect();
          const elementRect = element.getBoundingClientRect();

          if (rect.top < elementRect.top &&
              Math.abs(rect.left - elementRect.left) < 100) {
            return headerText;
          }
        }
      }

      current = parent;
      attempts++;
    }

    return null;
  }

  function parseBetText(text) {
    text = text.replace(/\s+/g, '');

    const overMatch = text.match(/^Over(\d+\.?\d*)(.+)/i);
    if (overMatch) {
      const threshold = parseFloat(overMatch[1]);
      const remainingText = overMatch[2];

      const oddsMatches = remainingText.match(/\d+\.\d{2}/g);
      if (oddsMatches && oddsMatches.length > 0) {
        const odds = parseFloat(oddsMatches[0]);
        if (isValidOdds(odds)) {
          return { type: 'Over', threshold, odds };
        }
      }
    }

    const underMatch = text.match(/^Under(\d+\.?\d*)(.+)/i);
    if (underMatch) {
      const threshold = parseFloat(underMatch[1]);
      const remainingText = underMatch[2];

      const oddsMatches = remainingText.match(/\d+\.\d{2}/g);
      if (oddsMatches && oddsMatches.length > 0) {
        const odds = parseFloat(oddsMatches[0]);
        if (isValidOdds(odds)) {
          return { type: 'Under', threshold, odds };
        }
      }
    }

    return null;
  }

  const clickableElements = document.querySelectorAll('button, [role="button"], a, div, span');

  clickableElements.forEach(element => {
    try {
      if (!isVisibleElement(element)) return;

      const elementText = extractText(element);
      if (!elementText || elementText.length > 150) return;

      const parsed = parseBetText(elementText);

      if (parsed) {
        const playerName = findPlayerName(element);

        if (playerName) {
          const betKey = `${playerName}-${parsed.type}-${parsed.threshold}-${parsed.odds}`;

          const isDuplicate = allBets.some(bet =>
            bet.key === betKey
          );

          if (!isDuplicate) {
            allBets.push({
              key: betKey,
              player: playerName,
              type: parsed.type,
              threshold: parsed.threshold,
              odds: parsed.odds
            });
          }
        }
      }
    } catch (e) {
      console.error('Error processing element:', e);
    }
  });

  const playerGroups = {};
  allBets.forEach(bet => {
    if (!playerGroups[bet.player]) {
      playerGroups[bet.player] = [];
    }
    playerGroups[bet.player].push({
      type: bet.type,
      threshold: bet.threshold,
      odds: bet.odds
    });
  });

  Object.keys(playerGroups).sort().forEach(playerName => {
    const bets = playerGroups[playerName].sort((a, b) => {
      if (a.type !== b.type) {
        return a.type === 'Over' ? -1 : 1;
      }
      return a.threshold - b.threshold;
    });

    players.push({
      name: playerName,
      bets: bets
    });
  });

  return {
    extracted_at: new Date().toISOString(),
    url: window.location.href,
    total_players: players.length,
    total_bets: allBets.length,
    players: players
  };
}

function copyToClipboard() {
  const copyBtn = document.getElementById('copyBtn');
  const status = document.getElementById('status');

  if (!extractedData) {
    showStatus('No data to copy', 'error');
    return;
  }

  const formattedText = formatBettingData(extractedData);

  navigator.clipboard.writeText(formattedText).then(() => {
    const originalText = copyBtn.textContent;
    copyBtn.textContent = 'Copied!';
    showStatus('Betting data copied to clipboard!', 'success');

    setTimeout(() => {
      copyBtn.textContent = originalText;
    }, 2000);
  }).catch(err => {
    showStatus('Failed to copy: ' + err.message, 'error');
  });
}

function showStatus(message, type) {
  const status = document.getElementById('status');
  status.textContent = message;
  status.className = `status ${type}`;
}
