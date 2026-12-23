/*
 * KS Theme: the two things the navigation pill cannot do with CSS alone.
 *  1. The details page has no side nav, so add a pill of plain links there.
 *  2. The pill is horizontal, but Kai moves through its side nav with Up/Down.
 *     Make Left/Right move along the pill and Down go into the page.
 *     (Gamepad d-pad arrives as synthetic keydown, so it is covered too.)
 *  3. Kai's details-page arrows stop at the top-right buttons. Left from there
 *     enters our pill; Right from its end goes back, Down or Tab into the page.
 */
(function () {
    'use strict';
    var KS = window.KS;
    if (!KS || window.__ksNav) return;
    window.__ksNav = true;

    var ICON = {
        search: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
        settings: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg>'
    };
    var LINKS = [
        ['#/search', 'Search', 'search'],
        ['#/', 'Home'],
        ['#/discover', 'Discover'],
        ['#/library', 'Library'],
        ['#/calendar', 'Calendar'],
        ['#/addons', 'Add-ons'],
        ['#/settings', 'Settings', 'settings']
    ];

    function build() {
        return KS.el('nav', { class: 'ks-nav', 'aria-label': 'Main' }, LINKS.map(function (l) {
            var icon = l[2];
            var a = KS.el('a', { href: l[0] });
            if (icon) {
                a.className = icon === 'search' ? 'ks-nav-search' : 'ks-nav-icon';
                a.setAttribute('aria-label', l[1]);
                a.innerHTML = ICON[icon];
            } else {
                a.textContent = l[1];
            }
            return a;
        }));
    }

    KS.onDom(function () {
        KS.qa(KS.cls('metadetails-container')).forEach(function (page) {
            if (!page.querySelector(':scope > .ks-nav')) page.appendChild(build());
        });
    });

    var PILL = '.vertical-nav-bar-container-UPAkA, .ks-nav';

    function visible(el) {
        var r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
    }

    var TOP_BUTTON = '.buttons-container-Oc5z1 .button-container-xT9_L';

    function detailEntry(page) {
        return KS.qa('.ks-d-primary:enabled, .ks-d-cast, [class*="action-buttons-container-"] [tabindex="0"]', page).filter(visible)
            .sort(function (a) { return a.classList.contains('ks-d-primary') ? -1 : 0; })[0];
    }

    // window + capture: runs before Kai's document-level handler.
    window.addEventListener('keydown', function (e) {
        if (!KS.enabled() || e.ctrlKey || e.altKey || e.metaKey) return;
        var active = document.activeElement;
        if (!active || !active.closest) return;
        var page = active.closest(KS.cls('metadetails-container'));
        var ours = active.closest('.ks-nav');
        if (e.key === 'Tab') {
            var into = ours && page && detailEntry(page);
            if (!into) return;
            e.preventDefault();
            e.stopImmediatePropagation();
            into.focus();
            return;
        }
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
        // details page: Left from the first top-right button enters the pill (not while the user menu is open)
        if (e.key === 'ArrowLeft' && page && active === KS.q(TOP_BUTTON, page) && !KS.q('.menu-container-B6cqK', page)) {
            var links = KS.qa(':scope > .ks-nav a', page);
            if (!links.length) return;
            e.preventDefault();
            e.stopImmediatePropagation();
            links[links.length - 1].focus();
            return;
        }
        // ...and Down from a top-right button goes back into the page (Kai leaves focus there)
        if (e.key === 'ArrowDown' && page && active.matches(TOP_BUTTON) && !KS.q('.menu-container-B6cqK', page)) {
            var back = detailEntry(page);
            if (!back) return;
            e.preventDefault();
            e.stopImmediatePropagation();
            back.focus();
            return;
        }
        var pill = active.closest(PILL);
        var search = active.closest('.main-nav-bars-container-wNjS5 .search-bar-container-asfq1:not(.active) .submit-button-container-MImNa');
        if (!pill && !search) return;

        var scope = (pill || active.closest('.main-nav-bars-container-wNjS5')).closest('.main-nav-bars-container-wNjS5, ' + KS.cls('metadetails-container'));
        if (!scope) return;
        var tabs = pill ? KS.qa('a', pill) : KS.qa('.vertical-nav-bar-container-UPAkA a', scope);
        var i = tabs.indexOf(active);
        var next = null;

        if (e.key === 'ArrowLeft') {
            if (pill) next = tabs[i - 1] || KS.q('.search-bar-container-asfq1 .submit-button-container-MImNa', scope);
        } else if (e.key === 'ArrowRight') {
            next = pill ? tabs[i + 1] || KS.q(TOP_BUTTON, scope) : tabs[0];
        } else if (e.key === 'ArrowDown') {
            var content = KS.q('.nav-content-container-zl9hQ', scope);
            if (content) {
                next = KS.qa('.meta-item-container-Tj0Ib', content).filter(visible)[0] ||
                    KS.qa('a[href], button, input, [tabindex="0"]', content).filter(visible)[0];
            } else if (ours) {
                next = detailEntry(scope);
            }
        }
        e.preventDefault();
        e.stopPropagation();
        if (next) next.focus();
    }, true);
})();
