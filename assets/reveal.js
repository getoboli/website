/*
    The scroll reveals: on the two home pages, and since 2026-12-16 on the
    text pages too (help, privacy, legal notice — both languages), so the
    whole site moves the same way. The text pages get the same fade-and-rise
    on their headings and blocks, and nothing more elaborate.

    It replaced CSS scroll timelines on 2026-12-13. Those hid every heading in
    their first frame and relied on the scroll position to bring it back; on
    an iPhone, swiping back to the page sometimes left the headings hidden
    until the page was scrolled. This script is built so that cannot happen:

    - It only ever hides what is **below the screen** — at load, and again
      when something is scrolled back down out of view, so it plays every
      time it arrives. Nothing on screen is ever hidden, not even for a frame.
    - Coming back from the back-forward cache shows everything still waiting
      at once.
    - With reduced motion, or with scripting off, it does nothing, and the
      page is simply there — the stylesheet never hides anything by itself.

    Like search.js it fetches nothing and loads nothing from anywhere else.
*/
(function () {
    "use strict";

    var isHome = document.body.classList.contains("home");
    var isProse = !!document.querySelector("main .prose");
    if (!isHome && !isProse) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (!("IntersectionObserver" in window)) return;

    var items = [].slice.call(document.querySelectorAll(isHome
        ? "main section > h2, main section > .lede, main section > .source, " +
          "main section > .actions, .steps li, .claims li, .card, .coin-row li, .win-stage, .showcase-text, .showcase-art, .widget-stack img"
        // Text pages: every heading and every block of the running text,
        // each FAQ entry on its own, the contents box and the to-do boxes.
        : ".prose h2, .prose section > p, .prose section > ul, .prose section > ol, " +
          ".prose section > .toc, .prose section > .todo, .prose .faq details"
    ));

    // A block inside another one that is already revealed (the heading inside
    // the contents box) would rise twice; the outer one carries it.
    items = items.filter(function (el) {
        return !items.some(function (other) {
            return other !== el && other.contains(el);
        });
    });

    function show(el) {
        el.classList.remove("reveal-pending");
        el.classList.add("revealed");
    }

    /*
        Coming back to this page must not replay anything (2026-12-13). On the
        way back — from the cache or by a fresh load the browser then scrolls
        to where you were — the positions are briefly not the real ones yet:
        the page measures as if at the top, everything under the hero looked
        "below the screen", was reset, and faded in again in front of you.

        So a return is a quiet spell: everything is shown at once with no
        transition, and nothing is reset until the page has settled. Fading
        in is for arriving at something new, not for coming back to it.
    */
    var root = document.documentElement;
    var quietUntil = 0;

    function quiet() {
        quietUntil = Date.now() + 700;
        root.classList.add("reveal-quiet");
        setTimeout(function () { root.classList.remove("reveal-quiet"); }, 700);
    }

    var entry = window.performance && performance.getEntriesByType
        ? performance.getEntriesByType("navigation")[0] : null;
    var returning = !!entry && entry.type === "back_forward";
    // Opening a link to a section (help.html#outcomes) is a jump into the
    // middle of the page, measured before the browser has scrolled there —
    // the same trap as coming back, so it is treated the same way.
    if (location.hash) returning = true;
    if (returning) quiet();

    var fold = window.innerHeight;

    // The widgets arrive one at a time — the small one, lower down and laid
    // over the other, a beat after the medium one — so their shared column
    // is left out and each picture is revealed on its own.
    items = items.filter(function (el) {
        return !(el.matches(".showcase-art") && el.querySelector(".widget-stack"));
    });

    items.forEach(function (el) {
        el.classList.add("js-reveal");
        // Cards and steps side by side arrive one after another, not as a
        // block. Three is the widest a row gets.
        if (el.matches(".steps li, .card")) {
            var index = [].indexOf.call(el.parentNode.children, el);
            el.style.setProperty("--d", (index % 3) * 0.1 + "s");
        }
        // The coins are one row of six even when the screen wraps them, and
        // they rise in order — Basic first, Cosmic last.
        // The picture follows its text by a beat.
        if (el.matches(".showcase-art")) {
            el.style.setProperty("--d", "0.12s");
        }
        if (el.matches(".widget-stack .shot-widget-medium")) {
            el.style.setProperty("--d", "0.12s");
        }
        if (el.matches(".widget-stack .shot-widget-small")) {
            el.style.setProperty("--d", "0.45s");
        }
        if (el.matches(".coin-row li")) {
            var place = [].indexOf.call(el.parentNode.children, el);
            el.style.setProperty("--d", place * 0.09 + "s");
        }
        if (!returning && el.getBoundingClientRect().top > fold) {
            el.classList.add("reveal-pending");
        } else {
            show(el);
        }
    });

    // One check per scrolled frame decides every block, on every page
    // (2026-12-16), with two lines a clear distance apart:
    //
    // - A block **arrives** as soon as its top reaches the bottom edge of the
    //   screen, so its fade is spent coming into view rather than leaving an
    //   empty gap on screen first.
    // - On the home pages a block that has arrived is **set back** only once
    //   it is RESET_GAP below that edge — out of sight for certain, so the
    //   next arrival plays again. The gap is the point. Earlier the reset
    //   happened at the same edge the arrival did, and a slow swipe up and
    //   down at the bottom of an iPhone screen set a heading back while it
    //   was still showing, then brought it back by reversing a fade that had
    //   barely started. CSS shortens a reversed transition by how little of
    //   the first one had run, so the heading came back in a blink.
    // - On the text pages a block arrives once and then stays: text being
    //   read should not fade out and back in as the reader scrolls up to
    //   check something.
    //
    // The screen height is the largest of the three sizes the browser
    // reports, so neither line can ever sit inside the visible area while
    // Safari's toolbars change size.
    var RESET_GAP = 120;
    var scheduled = false;

    function visibleHeight() {
        return Math.max(
            window.innerHeight,
            document.documentElement.clientHeight,
            window.visualViewport ? window.visualViewport.height : 0
        );
    }

    function check() {
        scheduled = false;
        var bottom = visibleHeight();
        var resetting = !isProse && Date.now() >= quietUntil;
        // Measure everything first, then change classes, so a frame costs
        // one layout rather than one per block.
        var reset = [];
        var tops = items.map(function (el) {
            return el.getBoundingClientRect().top;
        });
        items.forEach(function (el, i) {
            if (el.classList.contains("reveal-pending")) {
                if (tops[i] < bottom) show(el);
            } else if (resetting && tops[i] > bottom + RESET_GAP) {
                reset.push(el);
            }
        });
        // Set back without a transition: it is out of sight, and a fade-out
        // still running when the reader scrolls straight back would be
        // reversed — and so shortened into a blink — on arrival.
        reset.forEach(function (el) {
            el.style.transition = "none";
            el.classList.remove("revealed");
            el.classList.add("reveal-pending");
        });
        if (reset.length) {
            reset[0].getBoundingClientRect();
            reset.forEach(function (el) { el.style.transition = ""; });
        }
        if (isProse && !document.querySelector(".js-reveal.reveal-pending")) {
            window.removeEventListener("scroll", schedule);
            window.removeEventListener("resize", schedule);
        }
    }

    function schedule() {
        if (scheduled) return;
        scheduled = true;
        requestAnimationFrame(check);
    }

    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });
    if (window.visualViewport) {
        window.visualViewport.addEventListener("resize", schedule, { passive: true });
    }
    schedule();

    // The claim being read: the one crossing the middle third of the screen.
    var reading = new IntersectionObserver(function (changes) {
        changes.forEach(function (change) {
            change.target.classList.toggle("is-reading", change.isIntersecting);
        });
    }, { rootMargin: "-33% 0px -33% 0px" });

    [].forEach.call(document.querySelectorAll(".claims li"), function (el) {
        reading.observe(el);
    });

    // The Gold win clip plays from the start each time it comes into view —
    // the landing is the point, so joining it halfway would miss it — and
    // pauses once it is gone. It has no autoplay attribute, so with reduced
    // motion (this script returned above) or without scripting its poster
    // simply stands there.
    //
    // With motion the poster is taken away and the clip is wound back to its
    // first frame — an empty stretch of page — whenever it is off screen.
    // The poster is the burst at its fullest, and showing that while the clip
    // scrolled in gave away the ending before it played (2026-12-14).
    var clips = [].slice.call(document.querySelectorAll(".win-video"));
    var player = new IntersectionObserver(function (changes) {
        changes.forEach(function (change) {
            var clip = change.target;
            if (change.isIntersecting) {
                clip.currentTime = 0;
                var playing = clip.play();
                if (playing && playing.catch) playing.catch(function () {});
            } else {
                clip.pause();
                clip.currentTime = 0;
            }
        });
    }, { threshold: 0.5 });
    clips.forEach(function (clip) {
        clip.removeAttribute("poster");
        player.observe(clip);
    });

    // Searching the help page shows and hides answers with every keystroke.
    // Results have to be there at once, not drift up one by one while being
    // typed for, so a search shows everything it leaves standing.
    document.addEventListener("input", function (event) {
        if (!event.target.matches || !event.target.matches(".search-field")) return;
        quiet();
        items.forEach(show);
    });

    window.addEventListener("pageshow", function (event) {
        if (!event.persisted) return;
        quiet();
        items.forEach(show);
    });
})();
