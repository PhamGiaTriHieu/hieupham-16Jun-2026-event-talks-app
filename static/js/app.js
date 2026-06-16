// Global Application State
let state = {
    releases: [],          // Raw release data from API
    selectedUpdates: new Map(), // Map of selected update ID -> update detail object
    activeCategory: 'all',
    searchQuery: '',
    theme: 'dark'
};

// DOM Elements Cache
const DOM = {
    themeToggle: document.getElementById('theme-toggle'),
    refreshBtn: document.getElementById('refresh-btn'),
    searchInput: document.getElementById('search-input'),
    clearSearch: document.getElementById('clear-search'),
    categoryFilters: document.getElementById('category-filters'),
    loadingState: document.getElementById('loading-state'),
    errorState: document.getElementById('error-state'),
    errorMessage: document.getElementById('error-message'),
    emptyState: document.getElementById('empty-state'),
    feedContent: document.getElementById('feed-content'),
    retryBtn: document.getElementById('retry-btn'),
    cacheStatusText: document.getElementById('cache-status-text'),
    lastUpdatedText: document.getElementById('last-updated-text'),
    
    // Tweet Drawer Elements
    tweetDrawer: document.getElementById('tweet-drawer'),
    closeDrawer: document.getElementById('close-drawer'),
    selectionCount: document.getElementById('selection-count'),
    tweetTextarea: document.getElementById('tweet-textarea'),
    charCount: document.getElementById('char-count'),
    charCounter: document.getElementById('char-counter'),
    clearSelectionBtn: document.getElementById('clear-selection-btn'),
    tweetIntentBtn: document.getElementById('tweet-intent-btn')
};

// ==========================================================================
// Initialization & Event Listeners
// ==========================================================================
document.addEventListener('DOMContentLoaded', () => {
    initTheme();
    setupEventListeners();
    fetchReleases();
});

function setupEventListeners() {
    // Refresh & Retry
    DOM.refreshBtn.addEventListener('click', () => fetchReleases(true));
    DOM.retryBtn.addEventListener('click', () => fetchReleases(true));
    
    // Search
    DOM.searchInput.addEventListener('input', handleSearchInput);
    DOM.clearSearch.addEventListener('click', handleClearSearch);
    
    // Category Filtering
    DOM.categoryFilters.addEventListener('click', handleCategoryFilter);
    
    // Theme Toggle
    DOM.themeToggle.addEventListener('click', toggleTheme);
    
    // Drawer events
    DOM.closeDrawer.addEventListener('click', closeDrawer);
    DOM.clearSelectionBtn.addEventListener('click', clearSelection);
    DOM.tweetTextarea.addEventListener('input', updateCharCounter);
    DOM.tweetIntentBtn.addEventListener('click', openTwitterIntent);
}

// ==========================================================================
// Theme Management
// ==========================================================================
function initTheme() {
    const savedTheme = localStorage.getItem('theme');
    const systemPrefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    
    state.theme = savedTheme || (systemPrefersDark ? 'dark' : 'light');
    document.documentElement.setAttribute('data-theme', state.theme);
}

function toggleTheme() {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', state.theme);
    localStorage.setItem('theme', state.theme);
}

// ==========================================================================
// API Fetch & Feed Loading
// ==========================================================================
async function fetchReleases(forceRefresh = false) {
    showState('loading');
    
    // Spinner Animation for Refresh Button
    const refreshIcon = DOM.refreshBtn.querySelector('.refresh-icon');
    if (refreshIcon) refreshIcon.classList.add('spinning');
    
    try {
        const url = `/api/releases${forceRefresh ? '?refresh=true' : ''}`;
        const response = await fetch(url);
        
        if (!response.ok) {
            throw new Error(`Server returned HTTP status ${response.status}`);
        }
        
        const resData = await response.json();
        
        if (resData.status === 'error') {
            throw new Error(resData.message || 'Unknown server error');
        }
        
        state.releases = resData.data;
        
        // Clear any selections on full refresh
        state.selectedUpdates.clear();
        closeDrawer();
        
        // Update Stats Meta
        updateStatusMeta(resData);
        
        // Render Notes
        renderFeed();
        
    } catch (error) {
        console.error('Error fetching release notes:', error);
        DOM.errorMessage.textContent = error.message || 'Could not connect to the backend server.';
        showState('error');
    } finally {
        if (refreshIcon) refreshIcon.classList.remove('spinning');
    }
}

function updateStatusMeta(apiResult) {
    // Cache status text
    if (apiResult.source === 'cache') {
        DOM.cacheStatusText.textContent = 'Cached';
        DOM.cacheStatusText.parentElement.querySelector('.status-dot').className = 'status-dot orange';
    } else {
        DOM.cacheStatusText.textContent = 'Synced';
        DOM.cacheStatusText.parentElement.querySelector('.status-dot').className = 'status-dot green';
    }
    
    // Relative updated text
    const fetchedTime = new Date(apiResult.last_fetched * 1000);
    DOM.lastUpdatedText.textContent = `Last sync: ${fetchedTime.toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}`;
}

function showState(mode) {
    DOM.loadingState.style.display = mode === 'loading' ? 'flex' : 'none';
    DOM.errorState.style.display = mode === 'error' ? 'flex' : 'none';
    DOM.emptyState.style.display = mode === 'empty' ? 'flex' : 'none';
    DOM.feedContent.style.display = mode === 'content' ? 'flex' : 'none';
}

// ==========================================================================
// Rendering Engine
// ==========================================================================
function renderFeed() {
    // If empty list
    if (!state.releases || state.releases.length === 0) {
        showState('empty');
        return;
    }
    
    let renderedGroupsCount = 0;
    DOM.feedContent.innerHTML = '';
    
    // Loop through date groups
    state.releases.forEach((group, groupIndex) => {
        // Filter updates in this group
        const matchingUpdates = group.updates.filter(update => {
            // Category check
            const matchesCategory = state.activeCategory === 'all' || 
                update.type.toLowerCase() === state.activeCategory.toLowerCase();
                
            // Search text check
            let matchesSearch = true;
            if (state.searchQuery) {
                const query = state.searchQuery.toLowerCase();
                const typeText = update.type.toLowerCase();
                const contentText = stripHtml(update.content).toLowerCase();
                const dateText = group.date.toLowerCase();
                
                matchesSearch = typeText.includes(query) || 
                                contentText.includes(query) || 
                                dateText.includes(query);
            }
            
            return matchesCategory && matchesSearch;
        });
        
        // Skip rendering this group if no matching updates
        if (matchingUpdates.length === 0) {
            return;
        }
        
        renderedGroupsCount++;
        
        // Group Container
        const groupEl = document.createElement('div');
        groupEl.className = 'timeline-group';
        
        // Calculate relative date time if possible
        const relativeDateText = getRelativeDateLabel(group.date);
        
        // Sidebar element
        const sidebarHTML = `
            <div class="date-sidebar">
                <h2 class="release-date-title">${group.date}</h2>
                <div class="release-time-relative">${relativeDateText}</div>
                <a href="${group.link}" target="_blank" rel="noopener noreferrer" class="release-source-link">
                    <i data-lucide="external-link"></i> Feed Source
                </a>
            </div>
        `;
        
        // Cards container HTML
        const updatesContainer = document.createElement('div');
        updatesContainer.className = 'updates-list';
        
        // Render updates cards
        matchingUpdates.forEach((update, updateIndex) => {
            const cardEl = document.createElement('div');
            const typeClass = `type-${update.type.toLowerCase()}`;
            const isSelected = state.selectedUpdates.has(update.id);
            
            cardEl.className = `release-card ${typeClass} ${isSelected ? 'selected' : ''} animate-in`;
            cardEl.style.animationDelay = `${(updateIndex) * 0.05}s`;
            cardEl.dataset.id = update.id;
            
            // Add click-to-select event on the card body/checkbox
            cardEl.addEventListener('click', (e) => {
                // If user clicks a link inside description, do not toggle select
                if (e.target.tagName === 'A' || e.target.closest('a')) {
                    return;
                }
                
                // If user clicks the tweet button, trigger tweeting directly
                if (e.target.closest('.btn-card-tweet')) {
                    e.stopPropagation();
                    tweetSingleUpdate(group, update);
                    return;
                }
                
                toggleUpdateSelection(group, update);
            });
            
            cardEl.innerHTML = `
                <div class="card-select-container">
                    <div class="custom-checkbox">
                        <i data-lucide="check"></i>
                    </div>
                </div>
                <div class="card-content-area">
                    <div class="card-header-meta">
                        <span class="badge-category">${update.type}</span>
                        <div class="card-actions">
                            <button class="btn-card-tweet" title="Tweet this update">
                                <i data-lucide="twitter"></i>
                            </button>
                        </div>
                    </div>
                    <div class="update-description">
                        ${update.content}
                    </div>
                </div>
            `;
            
            updatesContainer.appendChild(cardEl);
        });
        
        groupEl.innerHTML = sidebarHTML;
        groupEl.appendChild(updatesContainer);
        DOM.feedContent.appendChild(groupEl);
    });
    
    // Refresh Lucide Icons on dynamic elements
    lucide.createIcons();
    
    // Show appropriate states
    if (renderedGroupsCount === 0) {
        showState('empty');
    } else {
        showState('content');
    }
}

// ==========================================================================
// Search & Filter Handlers
// ==========================================================================
function handleSearchInput(e) {
    state.searchQuery = e.target.value;
    
    if (state.searchQuery.trim().length > 0) {
        DOM.clearSearch.style.display = 'block';
    } else {
        DOM.clearSearch.style.display = 'none';
    }
    
    renderFeed();
}

function handleClearSearch() {
    DOM.searchInput.value = '';
    state.searchQuery = '';
    DOM.clearSearch.style.display = 'none';
    renderFeed();
}

function handleCategoryFilter(e) {
    const filterBtn = e.target.closest('.filter-tag');
    if (!filterBtn) return;
    
    // Update active classes
    const buttons = DOM.categoryFilters.querySelectorAll('.filter-tag');
    buttons.forEach(btn => btn.classList.remove('active'));
    filterBtn.classList.add('active');
    
    state.activeCategory = filterBtn.dataset.category;
    renderFeed();
}

// ==========================================================================
// Tweet Selection & Composition Logic
// ==========================================================================
function toggleUpdateSelection(group, update) {
    const id = update.id;
    const cardEl = document.querySelector(`.release-card[data-id="${id}"]`);
    
    if (state.selectedUpdates.has(id)) {
        state.selectedUpdates.delete(id);
        if (cardEl) cardEl.classList.remove('selected');
    } else {
        state.selectedUpdates.set(id, {
            id: id,
            type: update.type,
            date: group.date,
            link: group.link,
            text: stripHtml(update.content)
        });
        if (cardEl) cardEl.classList.add('selected');
    }
    
    // Refresh Checkbox Icon States
    lucide.createIcons();
    
    // Update Drawer UI
    updateTweetDrawer();
}

function clearSelection() {
    state.selectedUpdates.clear();
    
    // Remove selected classes from cards
    const cards = DOM.feedContent.querySelectorAll('.release-card.selected');
    cards.forEach(card => card.classList.remove('selected'));
    
    closeDrawer();
    lucide.createIcons();
}

function closeDrawer() {
    DOM.tweetDrawer.classList.remove('open');
}

function updateTweetDrawer() {
    const selectedCount = state.selectedUpdates.size;
    
    if (selectedCount === 0) {
        closeDrawer();
        return;
    }
    
    // Show drawer
    DOM.tweetDrawer.classList.add('open');
    DOM.selectionCount.textContent = `${selectedCount} selected`;
    
    // Generate draft text
    const draftText = compileTweetDraftText();
    DOM.tweetTextarea.value = draftText;
    
    // Update Character Count
    updateCharCounter();
}

function compileTweetDraftText() {
    const items = Array.from(state.selectedUpdates.values());
    
    if (items.length === 1) {
        // Single Item Template (Detailed)
        const item = items[0];
        const link = item.link;
        const typePrefix = `BigQuery [${item.type}] (${item.date}): `;
        
        // Standard Twitter URL counts as 23 characters.
        // We calculate remaining length: 280 - typePrefix.length - 24 (space + url) - 20 (hashtags)
        const maxTextLen = 280 - typePrefix.length - 24 - 20;
        
        let updateText = item.text.replace(/\s+/g, ' ').trim();
        if (updateText.length > maxTextLen) {
            updateText = updateText.substring(0, maxTextLen - 3) + '...';
        }
        
        return `${typePrefix}${updateText}\n\n${link} #BigQuery #GoogleCloud`;
    } else {
        // Multi-selection summary template
        let draft = `BigQuery Updates (${items[0].date}):\n`;
        const link = items[0].link; // Use first item's link as base
        
        items.forEach((item, index) => {
            const num = index + 1;
            let summaryText = item.text.replace(/\s+/g, ' ').trim();
            if (summaryText.length > 60) {
                summaryText = summaryText.substring(0, 57) + '...';
            }
            draft += `${num}. [${item.type}] ${summaryText}\n`;
        });
        
        draft += `\nRead more: ${link} #GoogleCloud`;
        return draft;
    }
}

// Calculate length with Twitter/X standard URL sizing rules (all links = 23 chars)
function calculateTwitterTextLength(text) {
    const urlRegex = /https?:\/\/[^\s]+/g;
    const replaced = text.replace(urlRegex, "12345678901234567890123");
    return replaced.length;
}

function updateCharCounter() {
    const text = DOM.tweetTextarea.value;
    const length = calculateTwitterTextLength(text);
    
    DOM.charCount.textContent = length;
    
    // Style adjustments for count thresholds
    DOM.charCounter.className = 'character-counter';
    DOM.tweetIntentBtn.disabled = false;
    
    if (length > 280) {
        DOM.charCounter.classList.add('danger');
        DOM.tweetIntentBtn.disabled = true; // Disable if too long
    } else if (length > 250) {
        DOM.charCounter.classList.add('warning');
    }
}

// Quick action: Tweet single item directly without multiple selection
function tweetSingleUpdate(group, update) {
    const date = group.date;
    const type = update.type;
    const link = group.link;
    const text = stripHtml(update.content).replace(/\s+/g, ' ').trim();
    
    const prefix = `BigQuery [${type}] (${date}): `;
    const maxTextLen = 280 - prefix.length - 24 - 20; // 24 = link + space, 20 = hashtags
    
    let cleanText = text;
    if (cleanText.length > maxTextLen) {
        cleanText = cleanText.substring(0, maxTextLen - 3) + '...';
    }
    
    const tweetText = `${prefix}${cleanText}\n\n${link} #BigQuery #GoogleCloud`;
    const shareUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(tweetText)}`;
    window.open(shareUrl, '_blank', 'noopener,noreferrer');
}

function openTwitterIntent() {
    const text = DOM.tweetTextarea.value;
    const length = calculateTwitterTextLength(text);
    
    if (length > 280) {
        alert("Your tweet text is too long! Please shorten it before sharing.");
        return;
    }
    
    const shareUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`;
    window.open(shareUrl, '_blank', 'noopener,noreferrer');
}

// ==========================================================================
// Helper Utility Functions
// ==========================================================================
function stripHtml(html) {
    let doc = new DOMParser().parseFromString(html, 'text/html');
    return doc.body.textContent || "";
}

function getRelativeDateLabel(dateString) {
    try {
        const entryDate = new Date(dateString);
        if (isNaN(entryDate.getTime())) return "";
        
        const today = new Date();
        // Clear times
        today.setHours(0,0,0,0);
        const entryDateClear = new Date(entryDate);
        entryDateClear.setHours(0,0,0,0);
        
        const diffTime = today - entryDateClear;
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
        
        if (diffDays === 0) return "Today";
        if (diffDays === 1) return "Yesterday";
        if (diffDays < 7) return `${diffDays} days ago`;
        
        const weeks = Math.floor(diffDays / 7);
        if (weeks === 1) return "1 week ago";
        return `${weeks} weeks ago`;
    } catch (e) {
        return "";
    }
}
