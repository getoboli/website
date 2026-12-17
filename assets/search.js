/*
    The help page's search, one of two scripts on this site (the other is
    reveal.js, the home page's scroll reveals).

    It is here because the help page is the App Store support URL: people
    arrive at it with one thing broken, among two dozen answers. Everything
    below works on text that is already in the page — there is no index to
    fetch, no model, no network call, and no third-party anything. That is a
    constraint rather than a preference: the privacy policy states that this
    search "searches the page you already have, and sends nothing anywhere",
    and that sentence has to stay true.

    Progressive enhancement, and the field proves it: the markup ships with
    `hidden` on it and this script is what removes it. With JavaScript off
    nobody is shown a search box that cannot search, and the page is exactly
    what it was before.

    What it is NOT: semantic search. Real intent matching needs embeddings,
    which means either a server to call or megabytes of model on a static
    page — the first contradicts the privacy policy, the second contradicts
    the whole site. What is here instead is three cheap things that cover the
    same ground for a page this size: stemming, so "blocked" meets "blocks";
    a small table of the words people use that the page doesn't; and a
    fallback that answers a question it couldn't match exactly with the
    nearest answers rather than with nothing.
*/
(function () {
    "use strict";

    var form = document.getElementById("help-search");
    var field = document.getElementById("help-search-field");
    var status = document.getElementById("help-search-status");
    var toc = document.querySelector(".toc");
    if (!form || !field || !status) return;

    /*
        Both help pages load this file. Everything below that depends on the
        language — stopwords, synonyms, how a word is cut down to its stem,
        and the sentences the status line says — is chosen once, here.

        The two tables are NOT translations of each other and must never
        become them: they are about how people phrase things in a language and
        which words a particular page happens to use, which is a different
        question in each.
    */
    var GERMAN = (document.documentElement.lang || "").slice(0, 2) === "de";

    /*
        Typographic punctuation is all over this page — "doesn't", "Select
        Apps", "Bad luck" — and nobody types it into a search field. Both
        sides go through here so a straight apostrophe finds a curly one.

        German also folds umlauts and ß, and that is not a convenience: the
        word splitter below keeps [a-z0-9'], so an unfolded "münze" would come
        apart into "m" and "nze" and match nothing at all. Folding both sides
        fixes that and buys the rest for free — somebody typing "muenze" is
        out of luck either way, but "munze" finds „Münze".
    */
    function normalise(text) {
        var out = text
            .toLowerCase()
            .replace(/[‘’]/g, "'")
            .replace(/[“”„]/g, '"')
            .replace(/[–—]/g, "-");
        if (GERMAN) {
            out = out
                .replace(/ä/g, "a")
                .replace(/ö/g, "o")
                .replace(/ü/g, "u")
                .replace(/ß/g, "ss");
        }
        return out.replace(/\s+/g, " ").trim();
    }

    /*
        Crude on purpose. It is not trying to be a stemmer — it only has to be
        the *same* crude on both sides, so that "blocked", "blocking" and
        "blocks" all arrive at "block" and meet there. Over-stemming costs the
        odd false match on a page of two dozen answers, which is cheap;
        under-stemming costs a miss, which is the thing being fixed.

        Short words are left alone, or "is" becomes "i".
    */
    function stemEnglish(word) {
        if (word.length < 4) return word;
        return word.replace(/(ing|ed|es|s)$/, "");
    }

    /*
        German needs two things English doesn't.

        It strips *repeatedly*, because German stacks its endings: one pass
        takes „Automationen" to "automation" and „Automation" to "automatio",
        which leaves them one letter apart and never meeting. Going round
        until nothing more comes off puts both at "automatio". The floor of
        three characters is what stops „Apps" dissolving.

        And the compound words are the real problem — „Sperrdauer",
        „Münzwurf", „Bildschirmzeit" are single words to a reader and two
        ideas to a searcher. Nothing here splits them; what reaches them is
        the prefix pass in score(), which in German is tried on the *stem*
        rather than on the typed word, so „Sperre" → "sperr" finds
        „Sperrdauer" and „gesperrt".
    */
    var GERMAN_ENDING = /(ern|em|en|er|es|e|n|s)$/;
    function stemGerman(word) {
        while (word.length > 3) {
            var shorter = word.replace(GERMAN_ENDING, "");
            if (shorter === word || shorter.length < 3) break;
            word = shorter;
        }
        return word;
    }

    var stem = GERMAN ? stemGerman : stemEnglish;

    /*
        Dropped from a query when there is anything else to go on. "How do I
        get my app to open" is four stopwords and two real words, and under
        the old rule the four were enough to match nothing at all.

        Listed unstemmed, and matched unstemmed, so that stripping an ending
        can never turn an ordinary word into a stopword by accident.
    */
    var STOP = {};
    (GERMAN
        ? "der die das den dem des ein eine einen einem einer eines und oder " +
          "aber von vom zu zum zur in im an am auf bei beim fur mit ohne als " +
          "aus ins ans aufs durch durchs nach vor uber unter gegen seit bis " +
          "wie was warum wieso weshalb wann wo wer welche welcher welches " +
          "welchen ob ist sind war waren wird werden wurde kann kannst " +
          "konnen konnte muss musste soll sollte will willst mochte habe " +
          "hat hatte haben ich mir mich mein meine meinen meinem du dir " +
          "dich dein deine deinen es sie ihr ihre sich wir uns man da dort " +
          "hier dies diese dieser dieses diesen dass denn nicht kein keine " +
          "keinen nichts alle jede jeder jedes etwas noch nur auch schon " +
          "wieder mehr sehr so doch mal bitte wenn jetzt immer gerade " +
          // „weg" earns its place here and it is the one that is not
          // obvious: as a noun it is all over this page („einen Weg aus
          // einer Sperre", „kein Weg direkt zum Wurf"), but what people type
          // is „meine Serie ist weg". Keeping it searchable cost the streak
          // question its own most likely query — measured: „meine serie ist
          // weg" returned three answers and the streak one was in none of
          // them. Dropping it leaves „weg aus der Sperre" to be carried by
          // „Sperre", which it is.
          "weg"
        : "a an the and or but of to in on at for from with without as is are was " +
          "be been it its this that there here i me my mine you your yours we our " +
          "do does did doing done can could will would should shall may might " +
          "how what why when where which who whose if then than so such not no " +
          "any some all every each about into out up down back again still just " +
          "get got have has had need want"
    ).split(" ").forEach(function (w) {
        STOP[w] = true;
    });

    /*
        The words people type that this page does not use, mapped onto the
        words it does. Keys and values are both stems, because the query is
        stemmed before it is looked up here and the page is stemmed before it
        is searched.

        Deliberately short. A table like this is hand-maintained and silently
        goes stale, so it earns its place only where the everyday word and the
        page's word genuinely have no letters in common — "money" and
        "purchase", "cheat" and "untick". Anything a stem already reaches
        ("blocking" → "block") must NOT be listed here.
    */
    var SYNONYM = GERMAN ? {
        // „Preis" and „Geld" appear nowhere in the German answers — the page
        // talks about „Kauf", „Premium" and „Abo" — so these carry their
        // weight outright.
        geld: ["kauf", "premium", "abo"],
        prei: ["kauf", "premium", "abo"],
        // „kosten" is the awkward one and was measured twice. The page uses
        // the verb in an ordinary sense — „er kostet etwas" about walking out
        // of a lock, „kostet dich also nichts" about the streak — so by the
        // rule the English table learned the hard way it looks like a synonym
        // that should not exist. It is here anyway, because without it
        // „was kostet das" returned three answers and the price was in none of
        // them, where English returns the subscription answer among its seven.
        // The cost is a wider result set; the alternative was a miss on the
        // commonest question a store page gets. Both inflections are listed
        // because the stemmer strips no -t.
        kost: ["kauf", "premium", "abo"],
        kostet: ["kauf", "premium", "abo"],
        erstattung: ["kauf", "wiederherstell"],
        ruckerstattung: ["kauf", "wiederherstell"],
        // The cheat case. The page's words for it are „Joker" and „Ausweg".
        schummel: ["jok", "ausweg"],
        trick: ["jok", "ausweg"],
        umgeh: ["jok", "ausweg"],
        verbiet: ["sperr"],
        fehl: ["problem", "kaputt"],
        bug: ["problem", "kaputt"],
        deinstallier: ["losch"],
        entfern: ["losch", "abwahl"],
        // Apple's German Shortcuts app is „Kurzbefehle", but plenty of people
        // say the English name, and „Automatisierung" is the ordinary German
        // word for what Apple calls „Automation".
        shortcut: ["kurzbefehl", "automatio"],
        automatisierung: ["automatio", "kurzbefehl"],
        // Likewise the two English words this app's own vocabulary is built on.
        streak: ["seri"],
        coin: ["munz"]
    } : {
        block: ["lock", "shield"],
        blok: ["lock", "shield"],
        shut: ["lock"],
        ban: ["lock"],
        restrict: ["lock", "shield"],
        cheat: ["untick", "slip"],
        bypas: ["untick", "slip"],
        skip: ["untick", "slip"],
        avoid: ["untick", "slip"],
        around: ["untick", "slip"],
        disabl: ["untick", "delet"],
        // Measured, not guessed: "out" and "pay" were in here and both are
        // ordinary English on this page — "walking out of a lock", "nothing
        // to pay" — so "how do I cheat" returned twelve answers and "get my
        // money back" led with "What happens when I lose?". A synonym has to
        // point at a word the page uses *as a topic*, not merely one it
        // contains.
        money: ["purchas", "premium"],
        price: ["purchas", "premium"],
        cost: ["purchas", "premium"],
        refund: ["purchas", "restor"],
        buy: ["purchas", "premium"],
        bought: ["purchas", "premium"],
        cancel: ["subscription", "purchas"],
        uninstal: ["delet"],
        remov: ["delet", "untick"],
        broken: ["work", "troubl"],
        bug: ["work", "troubl"],
        fail: ["work"],
        problem: ["work"],
        issu: ["work"],
        timer: ["countdown"],
        clock: ["countdown"],
        advert: ["advertis"],
        ad: ["advertis"],
        track: ["tracking", "data"],
        privat: ["privacy", "data"]
    };

    /* The page's own text, folded once at load — none of it ever changes. */
    function stemsOf(text) {
        var bag = {};
        normalise(text).split(/[^a-z0-9']+/).forEach(function (word) {
            if (word) bag[stem(word)] = true;
        });
        return bag;
    }

    var groups = [].slice.call(document.querySelectorAll(".faq-group"));
    var entries = [].slice.call(document.querySelectorAll(".faq details")).map(function (el) {
        var summary = el.querySelector("summary");
        return {
            el: el,
            group: el.closest(".faq-group"),
            // The question counts for more than the answer: someone typing
            // "streak" wants the streak question first, not the six answers
            // that mention one in passing.
            title: stemsOf(summary ? summary.textContent : ""),
            body: stemsOf(el.textContent),
            raw: normalise(el.textContent)
        };
    });
    if (!entries.length) return;

    form.hidden = false;

    /* One query word, with everything it is allowed to match. */
    function terms(query) {
        var words = query.split(/[^a-z0-9']+/).filter(Boolean);
        var meaningful = words.filter(function (w) { return !STOP[w]; });
        // All stopwords ("how do I") is still a question — fall back to the
        // lot rather than searching for nothing.
        return (meaningful.length ? meaningful : words).map(function (word) {
            var root = stem(word);
            return { word: word, stems: [root].concat(SYNONYM[root] || []) };
        });
    }

    function score(entry, list) {
        var total = 0;
        list.forEach(function (term) {
            var best = 0;
            term.stems.forEach(function (s) {
                if (entry.title[s]) best = Math.max(best, 3);
                else if (entry.body[s]) best = Math.max(best, 1);
            });
            // Prefixes, so "insta" still finds Instagram and "automat" finds
            // the automation. Only worth trying when the stems found nothing.
            //
            // German tries the stem as well as the typed word, and that is
            // what reaches inside its compounds: „Sperre" cuts down to
            // "sperr", which is a prefix of „Sperrdauer" and „gesperrt" where
            // the whole typed word is a prefix of neither.
            if (!best) {
                var prefixes = GERMAN ? [term.word, term.stems[0]] : [term.word];
                prefixes.forEach(function (p) {
                    if (!best && p.length > 3 && entry.raw.indexOf(p) !== -1) best = 1;
                });
            }
            total += best;
        });
        return total;
    }

    /* How many of the query's words an entry accounts for at all. */
    function covered(entry, list) {
        var n = 0;
        list.forEach(function (term) {
            if (score(entry, [term]) > 0) n++;
        });
        return n;
    }

    function reveal(chosen) {
        entries.forEach(function (entry) {
            var hit = chosen.indexOf(entry) !== -1;
            entry.el.hidden = !hit;
            // Closed is the resting state now, so this has to be set both
            // ways: an answer opened by one search must close again when the
            // next one doesn't match it, and when the field is emptied.
            entry.el.open = hit;
        });
        groups.forEach(function (group) {
            group.hidden = !entries.some(function (entry) {
                return entry.group === group && !entry.el.hidden;
            });
        });
    }

    function restAsFound() {
        entries.forEach(function (entry) {
            entry.el.hidden = false;
            entry.el.open = false;
        });
        groups.forEach(function (group) { group.hidden = false; });
    }

    /* The most a loose search will put on screen before it stops helping. */
    var SUGGESTIONS = 5;

    /*
        The status line, in the page's own language and with its own quotation
        marks — German opens a quote low („) where English opens it high (“).
    */
    var SAY = GERMAN ? {
        one: "1 Antwort",
        many: function (n) { return n + " Antworten"; },
        near: function (typed, n) {
            return "Nichts passt Wort für Wort zu „" + typed + "“. " +
                (n === 1 ? "Das kommt am nächsten:" : "Diese kommen am nächsten:");
        },
        none: function (typed) {
            return "Nichts passt zu „" + typed + "“. Versuch ein Wort aus der " +
                "App, etwa Sperre, Serie, Münze oder Kauf.";
        }
    } : {
        one: "1 answer",
        many: function (n) { return n + " answers"; },
        near: function (typed, n) {
            return "Nothing matches “" + typed + "” word for word. " +
                (n === 1 ? "This comes closest:" : "These come closest:");
        },
        none: function (typed) {
            return "Nothing matches “" + typed + "”. Try a word from the app, " +
                "like lock, streak, coin or purchase.";
        }
    };

    function render() {
        var typed = field.value.trim();
        var list = terms(normalise(field.value));

        if (!typed || !list.length) {
            restAsFound();
            status.textContent = "";
            return;
        }

        // Everything the query asked for, in one answer. This is the good
        // case and it stays exactly as precise as it was.
        var exact = entries.filter(function (entry) {
            return covered(entry, list) === list.length;
        });

        if (exact.length) {
            reveal(exact);
            status.textContent = exact.length === 1 ? SAY.one : SAY.many(exact.length);
            return;
        }

        // One or two letters are a word still being typed, not a question.
        // Guessing at them meant "Nothing matches “l”", then “lo”, flashing
        // past on the way to "lock" and reshuffling the list each time — so
        // a short query shows what genuinely matches it, or nothing at all.
        if (typed.length < 3) {
            restAsFound();
            status.textContent = "";
            return;
        }

        // Nothing matched every word — which is what a question phrased in
        // your own words looks like. Answer it with the closest answers
        // rather than with nothing, ranked by how much of the question each
        // one accounts for.
        var near = entries
            .map(function (entry) { return { entry: entry, score: score(entry, list) }; })
            .filter(function (row) { return row.score > 0; })
            .sort(function (a, b) { return b.score - a.score; })
            .slice(0, SUGGESTIONS)
            .map(function (row) { return row.entry; });

        if (near.length) {
            reveal(near);
            status.textContent = SAY.near(typed, near.length);
            return;
        }

        reveal([]);
        status.textContent = SAY.none(typed);
    }

    /*
        The results move rather than cut (2026-12-13). Answers that stay glide
        from where they were to where they now sit; answers that arrive fade
        in. Done by measuring every answer before and after the filter and
        animating the difference ("FLIP"), on the answers themselves.

        **Not a view transition, which was the first version and is the
        reason for this one.** A view transition photographs the whole page
        and cross-fades the photographs, and on an iPhone with the keyboard up
        that photograph sits in the wrong place: the page jumped on every key,
        and a still of the empty field flashed under the real one. Moving only
        the answers leaves the field, the keyboard and the scroll alone.

        Only where the reader has not asked for less motion. Keystrokes are
        gathered for a moment first, so a word typed quickly moves the list
        once rather than once per letter.
    */
    var animates = typeof Element.prototype.animate === "function" &&
        !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    var EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";
    var movers = entries.map(function (entry) { return entry.el; });
    groups.forEach(function (group) {
        var heading = group.querySelector("h2");
        if (heading) movers.push(heading);
    });
    var footer = document.querySelector(".site-footer");
    if (footer) movers.push(footer);

    function shown(el) { return el.getClientRects().length > 0; }

    function renderMoving() {
        var before = new Map();
        movers.forEach(function (el) {
            if (shown(el)) before.set(el, el.getBoundingClientRect().top);
        });

        render();

        movers.forEach(function (el) {
            if (!shown(el)) return;
            var top = el.getBoundingClientRect().top;
            if (before.has(el)) {
                var dy = before.get(el) - top;
                if (Math.abs(dy) < 1) return;
                el.animate(
                    [{ transform: "translateY(" + dy + "px)" }, { transform: "none" }],
                    { duration: 420, easing: EASE }
                );
            } else {
                el.animate(
                    [{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }],
                    { duration: 380, delay: 80, easing: EASE, fill: "backwards" }
                );
            }
        });
    }

    var pending = 0;

    function apply() {
        if (!animates) { render(); return; }
        clearTimeout(pending);
        pending = setTimeout(renderMoving, 120);
    }

    field.addEventListener("input", apply);

    /*
        The jump list stays put while a search is running — it is the fastest
        way back out of one. It used to hide itself, on the reasoning that it
        points at headings a filter may have removed; keeping it and making
        the link *undo the filter* is the better half of that trade, because
        then the link always lands somewhere.
    */
    if (toc) {
        toc.addEventListener("click", function (event) {
            if (!event.target.closest("a") || !field.value) return;
            field.value = "";
            // Straight away, not animated: the link scrolls to its group in this
            // same click, and that group has to be back on the page first.
            clearTimeout(pending);
            render();
        });
    }

    field.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && field.value) {
            field.value = "";
            apply();
        }
    });

    // A search field in a page with nothing to submit to. Enter must not
    // reload the page out from under the results.
    form.addEventListener("submit", function (event) {
        event.preventDefault();
        apply();
    });

    /*
        Arriving from elsewhere with a query already in hand — /help.html?q=streak
        — which is what a link in a support reply looks like.
    */
    var initial = new URLSearchParams(window.location.search).get("q");
    if (initial) {
        field.value = initial;
        render();
    }
})();

/*
    Opening and closing an answer, slowly (2026-12-13, on his call: the
    browser's instant toggle read as abrupt, and closing must glide too).

    A `<details>` cannot be animated by CSS alone in every browser yet — its
    content has no height to transition to until it is open, and it is gone
    the moment it closes. So the click is taken over: opening sets `open` first
    and then grows the answer from nothing; closing shrinks it first and only
    then removes `open`. `is-closing` turns the minus back into a plus at the
    start of a close rather than at its end.

    Searches still set `open` directly — their movement is the view
    transition's job, not this one's. With reduced motion, or without this
    script, answers open and close as the browser does it.
*/
(function () {
    "use strict";

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (typeof Element.prototype.animate !== "function") return;

    var DURATION = 520;
    var EASING = "cubic-bezier(0.4, 0, 0.2, 1)";

    [].slice.call(document.querySelectorAll(".faq details")).forEach(function (details) {
        var summary = details.querySelector("summary");
        var answer = details.querySelector(":scope > div");
        if (!summary || !answer) return;

        var running = null;

        function finish() {
            running = null;
            answer.style.overflow = "";
            details.classList.remove("is-closing");
        }

        summary.addEventListener("click", function (event) {
            event.preventDefault();

            // A click during an animation turns it round from where it is.
            // A closed answer counts as nothing: WebKit still reports the
            // full laid-out height of content inside a closed `details`, and
            // growing from that to the same height is no animation at all.
            var from = details.open ? answer.getBoundingClientRect().height : 0;
            if (running) { running.cancel(); }

            answer.style.overflow = "hidden";

            // The answer's bottom padding moves with it. Left out, a box can
            // never be shorter than its padding, so the first and last 16px
            // of every animation had nothing to show and read as a stall.
            var pad = getComputedStyle(answer).paddingBottom;

            if (details.open && !details.classList.contains("is-closing")) {
                details.classList.add("is-closing");
                running = answer.animate(
                    [{ height: from + "px", paddingBottom: pad, opacity: 1 }, { height: "0px", paddingBottom: "0px", opacity: 0 }],
                    { duration: DURATION, easing: EASING }
                );
                running.onfinish = function () {
                    details.open = false;
                    finish();
                };
            } else {
                details.classList.remove("is-closing");
                details.open = true;
                var to = answer.scrollHeight;
                running = answer.animate(
                    [{ height: from + "px", paddingBottom: from ? pad : "0px", opacity: from ? 1 : 0 }, { height: to + "px", paddingBottom: pad, opacity: 1 }],
                    { duration: DURATION, easing: EASING }
                );
                running.onfinish = finish;
            }
        });
    });
})();
