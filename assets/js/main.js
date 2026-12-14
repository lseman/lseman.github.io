/* --------------------------------------------------------------------------
   Project search
   -------------------------------------------------------------------------- */
(function initSearch() {
	const input = document.getElementById("search");
	const cards = document.querySelectorAll("[data-search]");
	if (!input) return;
	input.addEventListener("input", (e) => {
		const q = e.target.value.trim().toLowerCase();
		cards.forEach((card) => {
			const match = card.getAttribute("data-search").toLowerCase().includes(q);
			card.hidden = !match;
		});
 document.querySelector("#no-projects").hidden = [...cards].some(card=>!card.hidden);
	});
})();

/* --------------------------------------------------------------------------
   Footer year
   -------------------------------------------------------------------------- */
(function setYear() {
	document.querySelectorAll(".current-year").forEach((el) => {
		el.textContent = new Date().getFullYear();
	});
})();

/* --------------------------------------------------------------------------
   Publications, GitHub, Scholar metrics, Word Cloud
   -------------------------------------------------------------------------- */
let cachedAuthorData = null;

// Resolves once cachedAuthorData has been populated (or the SS fetch fails)
let _authorDataResolve;
const authorDataReady = new Promise((resolve) => {
	_authorDataResolve = resolve;
});

/* — helpers — */
function escapeHtml(value) {
	return String(value ?? "").replace(
		/[&<>"']/g,
		(char) =>
			({
				"&": "&amp;",
				"<": "&lt;",
				">": "&gt;",
				'"': "&quot;",
				"'": "&#39;",
			})[char],
	);
}

function safeExternalUrl(value) {
	if (!value) return "";
	try {
		const url = new URL(String(value), window.location.href);
		return ["http:", "https:", "mailto:"].includes(url.protocol)
			? url.href
			: "";
	} catch {
		return "";
	}
}

function safeInteger(value) {
	const number = Number(value);
	return Number.isFinite(number) ? Math.max(0, Math.round(number)) : null;
}

/* — DOM refs — */
const STATUS = document.getElementById("pub-status");
const LIST = document.getElementById("pub-list");
const EMPTY = document.getElementById("pub-empty");
/* — Semantic Scholar — */
async function trySemanticScholar() {
	const CACHE_KEY = "semantic_scholar_pubs_v1";
	const CACHE_TTL = 6 * 60 * 60 * 1000; // 6 h

	try {
		const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || "null");
		if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
			console.log("Using cached publications");
			// authorData won't be populated via this path – unblock metrics immediately
			_authorDataResolve(null);
			return cached.data;
		}
	} catch (e) {
		console.log("Cache read error:", e);
	}

	const authorQuery = encodeURIComponent("Laio O. Seman");
	const searchUrl = `https://api.semanticscholar.org/graph/v1/author/search?query=${authorQuery}&limit=5&fields=name,affiliations,authorId,citationCount,hIndex`;

	const sr = await fetch(searchUrl, {
		headers: { Accept: "application/json" },
		signal: AbortSignal.timeout(10000),
	});
	if (sr.status === 429)
		throw new Error("Rate limited by Semantic Scholar API");
	if (!sr.ok) throw new Error("author search failed");

	const sj = await sr.json();
	const candidate =
		(sj?.data || []).find((a) => /laio/i.test(a.name || "")) ||
		(sj?.data || [])[0];
	if (!candidate?.authorId) throw new Error("no authorId");

	cachedAuthorData = candidate;
	_authorDataResolve(candidate); // signal metrics loader

	const papersUrl = `https://api.semanticscholar.org/graph/v1/author/${candidate.authorId}/papers?limit=20&fields=title,year,venue,url,authors,externalIds,abstract,citationCount`;
	const pr = await fetch(papersUrl, {
		headers: { Accept: "application/json" },
		signal: AbortSignal.timeout(10000),
	});
	if (pr.status === 429)
		throw new Error("Rate limited by Semantic Scholar API");
	if (!pr.ok) throw new Error("papers fetch failed");

	const pj = await pr.json();
	const items = (pj?.data || []).map((p) => ({
		title: p.title,
		year: p.year,
		venue: p.venue,
		abstract: p.abstract || p.tldr,
		url:
			p.url ||
			(p.externalIds?.ArXiv
				? `https://arxiv.org/abs/${p.externalIds.ArXiv}`
				: ""),
		authors: (p.authors || []).map((a) => a.name),
		citationCount: p.citationCount || null,
	}));

	try {
		localStorage.setItem(
			CACHE_KEY,
			JSON.stringify({ timestamp: Date.now(), data: items }),
		);
	} catch (e) {
		console.log("Cache write error:", e);
	}

	return items;
}

/* — Local publications.json — */
async function tryLocalPublicationsJson() {
	const r = await fetch("./publications.json", {
		cache: "no-store",
		signal: AbortSignal.timeout(5000),
	});
	if (!r.ok) throw new Error("no local publications.json");
	const j = await r.json();
	return Array.isArray(j) ? j : j.publications || j.items || [];
}

/* — Render publications list — */
/* Classify a paper into a research area tag based on title/venue keywords */
function classifyPaper(p) {
 if (p.area) return p.area;
	const text = (
		(p.title || "") +
		" " +
		(p.venue || "") +
		" " +
		(p.abstract || "")
	).toLowerCase();
	const orKw =
		/routing|vehicle|vrp|branch|price|decompos|scheduling|combinatorial|integer|linear programming|column generation|operations research|milp|ilp|heuristic|metaheuristic|exact method|optimization/;
	const tsKw =
		/forecast|time.?series|temporal|sequence|attention|transformer|lstm|recurrent|prediction|autoregressive/;
	const mlKw =
		/machine learning|deep learning|neural|reinforcement|graph neural|embedding|classification|regression|convolutional|bert|gpt|language model/;
	if (tsKw.test(text)) return "ts";
	if (orKw.test(text)) return "or";
	if (mlKw.test(text)) return "ml";
	return "or"; // default for academic OR/ML researcher
}

const paperQuery = document.getElementById("paper-query");
const paperCount = document.getElementById("paper-count");
const paperFilters = document.querySelectorAll(".pub-filter-btn");
let indexedPapers = null;
let paperArea = "selected";

function renderPublications(items) {
	indexedPapers = [...(items || [])].sort((a, b) => (b.year || 0) - (a.year || 0));
	showMatchingPapers();
	buildAndRenderCloudFrom(indexedPapers);
}

function showMatchingPapers() {
	if (!indexedPapers || !LIST) return;
	const terms = paperQuery.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
	const matches = indexedPapers.filter((paper) => {
		if(paperArea==="selected") return paper.selected;
if (paperArea !== "all" && classifyPaper(paper) !== paperArea) return false;
		const authors = (paper.authors || []).map(author => typeof author === "string" ? author : author.name);
		const text = [paper.title, ...authors, paper.venue, paper.year].join(" ").toLowerCase();
		return terms.every(term => text.includes(term));
	});

 LIST.replaceChildren();
 EMPTY.classList.toggle("hidden",matches.length>0);
 paperCount.textContent=matches.length+(matches.length===1?" paper":" papers");
if (LIST) {
		matches.forEach((p, idx) => {
			const li = document.createElement("li");
			const area = classifyPaper(p);
			li.className = "pub-card reveal";
			li.dataset.area = area;
			const title = escapeHtml(p.title || "Untitled");
			const venue = escapeHtml(p.venue || "");
			const year = safeInteger(p.year);
			const abstract = escapeHtml(p.abstract || p.tldr || "").slice(0, 160);
			const url = safeExternalUrl(p.url);
			const citationCount = safeInteger(p.citationCount);
			const tagLabel = area === "or" ? "OR" : area === "ml" ? "ML" : "TS";

			// Display only the publication year supplied by the source.
			const dateStr = year ? String(year) : "";

			// Split title into main + subtitle if it has " - "
			let mainTitle = title;
			let subtitle = "";
			const dashIdx = title.indexOf(" - ");
			if (dashIdx > 0) {
				mainTitle = title.slice(0, dashIdx);
				subtitle = title.slice(dashIdx + 3);
			}

			// Build the title line with link
			const titleLine = url
				? `<a href="${url}" target="_blank" rel="noopener noreferrer" class="pub-link">${mainTitle}</a>${subtitle ? " - " + subtitle : ""}`
				: title;

			// Build academic citation (APA-like)
		const authors = Array.isArray(p.authors) && p.authors.length
		  ? p.authors.map((author) => {
			    const name = typeof author === "string" ? author : author.name || "";
			    // Convert "Last, First" or "First Last" → "L., F. M."
			    const parts = name.trim().split(/\s+/);
			    if (parts.length <= 1) return escapeHtml(name);
			    let last;
			    let firsts = [];
			    // Check for "Last, First" format
			    if (name.includes(",")) {
			      const [l, ...f] = name.split(",").map((s) => s.trim());
			      last = l;
			      firsts = f.join(" ").split(/\s+/).filter(Boolean);
			    } else {
			      last = parts.pop();
			      firsts = parts;
			    }
			    const initials = firsts.map((f) => escapeHtml(f.charAt(0) + ".")).join(" ");
			    return `${escapeHtml(last)}, ${initials}`;
		    }).join("; ")
		  : "";

		const citationText = authors && year
		  ? `${authors} (${year}). ${title}.${venue ? ` <em>${venue}</em>` : ``}`
		  : "";

		li.innerHTML = `
        <div class="pub-margin">${p.illustration ? `<svg aria-hidden="true"><use href="#paper-${escapeHtml(p.illustration)}"/></svg>` : ""}<time>${dateStr}</time><span>${tagLabel}</span></div><div class="pub-gitlog">
          <div class="pub-gitlog-line">
            <span class="pub-title-main">${titleLine}</span>
            ${citationText ? `<button type="button" class="cite-btn" aria-expanded="false" aria-controls="citation-${idx}">[ cite ]</button>` : ""}
          </div>

          ${Array.isArray(p.authors) && p.authors.length ? `<p class="pub-authors">${p.authors.map((author) => escapeHtml(typeof author === "string" ? author : author.name || "").replace(/^(L\.|Laio).*Seman$/i, "<strong>$&</strong>")).join(", ")}</p>` : ""}
          ${abstract ? `<div class="pub-gitlog-desc">${abstract}${abstract.length >= 160 ? "…" : ""}</div>` : ""}
          ${citationText ? `<div id="citation-${idx}" class="pub-citation-block" hidden>
            <div class="citation-apa"><p>${citationText}</p></div>
            <button type="button" class="cite-btn copy-citation">Copy citation</button>
            <span role="status"></span>
          </div>` : ""}
          <div class="pub-gitlog-footer">
            ${venue ? `<span class="pub-venue">${venue}</span>` : ""}
            ${citationCount ? `<span class="pub-cite-badge">${citationCount} citations</span>` : ""}
            ${url ? `<a href="${url}" target="_blank" rel="noopener noreferrer" class="pub-link-btn" aria-label="Read ${title}">Read ↗</a>` : ""}
          </div>
        </div>
      `;

			if (citationText) {
				const toggle = li.querySelector("[aria-controls]");
				const panel = li.querySelector(".pub-citation-block");
				const feedback = panel.querySelector('[role="status"]');
				toggle.addEventListener("click", () => {
					panel.hidden = !panel.hidden;
					toggle.setAttribute("aria-expanded", String(!panel.hidden));
					feedback.textContent = "";
				});
				panel.querySelector(".copy-citation").addEventListener("click", async () => {
					try {
						await navigator.clipboard.writeText(panel.querySelector("p").textContent);
						feedback.textContent = "Copied.";
					} catch {
						feedback.textContent = "Select the citation above and copy it manually.";
					}
				});
			}
			LIST.appendChild(li);
			li.classList.add("show");
		});
	}

}

paperQuery.addEventListener("input", ()=>{
if(paperArea==="selected") document.querySelector('[data-filter="all"]').click();
else showMatchingPapers();
});
for (const button of paperFilters) {
	button.setAttribute("aria-pressed", String(button.dataset.filter === paperArea));
	button.addEventListener("click", () => {
		paperArea = button.dataset.filter;
 if(paperArea==="selected")paperQuery.value="";
		for (const filter of paperFilters) {
			const selected = filter.dataset.filter === paperArea;
			filter.classList.toggle("active", selected);
			filter.setAttribute("aria-pressed", String(selected));
		}
		showMatchingPapers();
	});
}

/* --------------------------------------------------------------------------
   GitHub repos
   -------------------------------------------------------------------------- */
const GH_STATUS = document.getElementById("gh-status");
const GH_LIST = document.getElementById("gh-list");

function renderRepos(repos) {
	if (!GH_LIST) return;
	GH_LIST.innerHTML = "";
	if (!repos || !repos.length) {
		if (GH_STATUS) GH_STATUS.textContent = "No repositories";
		return;
	}
	const ownRepos = repos.filter((r) => !r.fork);
	const top = ownRepos
		.sort((a, b) => (b.stargazers_count || 0) - (a.stargazers_count || 0))
		.slice(0, 6);

	for (const r of top) {
		const repoUrl = safeExternalUrl(r.html_url);
		const jsonText = (value) =>
			escapeHtml(JSON.stringify(String(value)).slice(1, -1));
		const repoName = jsonText(r.name || "Repository");
		const repoDescription = jsonText(
			r.description || "No description available",
		);
		const repoLanguage = r.language ? jsonText(r.language) : "";
		const stars = safeInteger(r.stargazers_count) || 0;
		const card = document.createElement(repoUrl ? "a" : "article");
		card.className = "jcard";
		if (repoUrl) {
			card.href = repoUrl;
			card.target = "_blank";
			card.rel = "noopener noreferrer";
		}

card.innerHTML = `<h3>${repoName}</h3><p>${repoDescription}</p><small>${repoLanguage} · ★ ${stars}</small>`;
		GH_LIST.appendChild(card);
	}
	if (GH_STATUS) GH_STATUS.textContent = "Loaded";
}

async function tryGitHubAPI() {
	const CACHE_KEY = "github_repos_v1";
	const CACHE_TTL = 1 * 60 * 60 * 1000; // 1 h

	try {
		const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || "null");
		if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
			console.log("Using cached GitHub repos");
			return cached.data;
		}
	} catch (e) {
		console.log("Cache read error:", e);
	}

	const r = await fetch(
		"https://api.github.com/users/lseman/repos?per_page=100&sort=updated",
		{
			headers: { Accept: "application/vnd.github+json" },
			signal: AbortSignal.timeout(10000),
		},
	);
	if (r.status === 429 || r.status === 403)
		throw new Error("Rate limited by GitHub API");
	if (!r.ok) throw new Error("github api failed");

	const data = await r.json();
	try {
		localStorage.setItem(
			CACHE_KEY,
			JSON.stringify({ timestamp: Date.now(), data }),
		);
	} catch (e) {
		console.log("Cache write error:", e);
	}

	return data;
}

function updateProfileStats({ citationCount, paperCount, hIndex }) {
const stats = [[citationCount,"citations"],[paperCount,"papers"],[hIndex,"h-index"]]
.filter(([value])=>value!=null).map(([value,label])=>value.toLocaleString()+" "+label);
if(stats.length) document.querySelector("#metrics").textContent="Semantic Scholar · "+stats.join(" · ");
}
/* --------------------------------------------------------------------------
   Scholar metrics (via Semantic Scholar)
   -------------------------------------------------------------------------- */
(async function loadScholarMetrics() {
	const CACHE_KEY = "scholar_metrics_cache_v1";
	const TTL_MS = 24 * 60 * 60 * 1000; // 24 h

	try {
		const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || "null");
		if (cached && Date.now() - cached.ts < TTL_MS) {
			updateProfileStats(cached.data);
			return;
		}
	} catch {
		/* ignore */
	}

	// Wait for the publications fetch to populate cachedAuthorData (15 s max)
	await Promise.race([
		authorDataReady,
		new Promise((r) => setTimeout(r, 15000)),
	]);

	async function getAuthorDetails(id) {
		const r = await fetch(
			`https://api.semanticscholar.org/graph/v1/author/${id}?fields=name,url,citationCount,hIndex,paperCount`,
			{
				headers: { Accept: "application/json" },
				signal: AbortSignal.timeout(10000),
			},
		);
		if (r.status === 429) throw new Error("Rate limited");
		if (!r.ok) throw new Error("author details failed");
		return r.json();
	}

	try {
		// Determine authorId: prefer the one set by the publications fetch,
		// but do our own lookup when returning from cache didn't populate it.
		let authorId = cachedAuthorData?.authorId ?? null;
		let authorSnapshot = cachedAuthorData;

		if (!authorId) {
			const authorQuery = encodeURIComponent("Laio O. Seman");
			const sr = await fetch(
				`https://api.semanticscholar.org/graph/v1/author/search?query=${authorQuery}&limit=5&fields=name,authorId,citationCount,hIndex`,
				{
					headers: { Accept: "application/json" },
					signal: AbortSignal.timeout(10000),
				},
			);
			if (sr.status === 429) throw new Error("Rate limited");
			if (!sr.ok) throw new Error("author search failed");
			const sj = await sr.json();
			const candidate =
				(sj?.data || []).find((a) => /laio/i.test(a.name || "")) ||
				(sj?.data || [])[0];
			if (!candidate?.authorId) throw new Error("no authorId found");
			authorId = candidate.authorId;
			authorSnapshot = candidate;
		}

		const detail = await getAuthorDetails(authorId);
		const data = {
			hIndex: detail.hIndex ?? authorSnapshot?.hIndex ?? null,
			citationCount:
				detail.citationCount ?? authorSnapshot?.citationCount ?? null,
			paperCount: detail.paperCount ?? null,
		};
		updateProfileStats(data);
		try {
			localStorage.setItem(CACHE_KEY, JSON.stringify({ ts: Date.now(), data }));
		} catch {
			/* ignore */
		}
	} catch (error) {
		console.log("Scholar metrics error:", error.message);
	}
})();

/* --------------------------------------------------------------------------
   Word cloud
   -------------------------------------------------------------------------- */

const TOP_TERMS_OL = document.getElementById("top-terms");

const STOP = new Set(
	// articles, conjunctions, prepositions
	(
		"a,an,and,are,as,at,be,by,for,from,has,have,in,is,its,of,on,or,that,the,to,was,were,with,via,into,through,over,under,between,within,without,about,above,after,against,along,among,around,before,behind,below,beside,beyond,during,except,inside,near,off,onto,out,outside,since,toward,towards,upon,per," +
		// pronouns & determiners
		"we,you,they,he,she,it,i,me,my,our,your,their,his,her,us,who,whom,whose,which,what,this,these,those,each,every,any,all,both,few,more,most,other,some,such,no,nor,not,only,own,same,so,than,too,very," +
		// auxiliaries & common verbs
		"do,does,did,done,doing,be,been,being,have,had,having,will,would,shall,should,may,might,must,can,could,also,just,even,still,already,yet,often,well,much,many,its,ago," +
		// academic filler — discourse & rhetorical
		"propose,proposes,proposed,proposing,present,presents,presented,presenting,introduce,introduces,introduced,show,shows,showed,shown,showing,demonstrate,demonstrates,demonstrated,study,studies,studied,investigate,investigates,investigated,examine,examines,examined,explore,explores,explored,develop,develops,developed,consider,considers,considered,provide,provides,provided,address,addresses,addressed,achieve,achieves,achieved,apply,applies,applied,based,use,used,uses,using,make,made,makes,making,find,finds,found,finding,give,gives,given,include,includes,included,compare,compared,compares,extend,extends,extended,evaluate,evaluates,evaluated,analyze,analyzes,analyzed,analyse,analyses,analysed,improve,improves,improved,allow,allows,allowed,require,requires,required,obtain,obtains,obtained,yield,yields,yielded,derive,derives,derived,define,defines,defined,compute,computes,computed,focus,focuses,focused,formulate,formulates,formulated,describe,describes,described,discuss,discusses,discussed,design,designs,designed,build,builds,built,test,tests,tested,validate,validates,validated,verify,verifies,verified,train,trains,trained,learn,learns,learned,solve,solves,solved,tackle,tackles,tackled,handle,handles,handled,combine,combines,combined,integrate,integrates,integrated,leverage,leverages,leveraged,exploit,exploits,exploited," +
		// generic academic nouns/adjectives that add no topic signal
		"paper,work,approach,method,framework,system,model,task,problem,result,results,performance,experiment,experiments,evaluation,analysis,data,dataset,set,number,type,way,case,form,level,point,order,part,terms,term,value,values,different,new,large,high,low,small,general,specific,various,several,current,existing,previous,recent,further,additional,key,main,first,second,two,three,one,zero,based,via,well,however,therefore,thus,hence,moreover,furthermore,additionally,consequently,respectively,namely,i.e,e.g,et,al,fig,table,section,equation,eq,theorem,lemma,proof,et"
	).split(","),
);

function buildCorpus(items) {
	return items
		.map((p) => [p.title, p.abstract, p.tldr].filter(Boolean).join(" "))
		.join(" ");
}

function computeFrequencies(text) {
	const counts = new Map();
	for (const tok of (text.match(/[A-Za-zÀ-ÖØ-öø-ÿ0-9-]+/g) || []).map((t) =>
		t.toLowerCase(),
	)) {
		if (tok.length < 4 || STOP.has(tok)) continue;
		counts.set(tok, (counts.get(tok) || 0) + 1);
	}
	return counts;
}

function topN(counts, n = 30) {
	return Array.from(counts.entries())
		.filter(([, c]) => c >= 2)
		.sort((a, b) => b[1] - a[1])
		.slice(0, n);
}

function renderTopTerms(list, data) {
	if (!list) return;
	list.innerHTML = "";
	for (const [term, count] of data.slice(0, 15)) {
		const li = document.createElement("li");
		li.innerHTML = `<span class="inline-block px-2 py-0.5 rounded-full border border-neutral-200 me-2 text-xs">${safeInteger(count) || 0}</span>${escapeHtml(term)}`;
		list.appendChild(li);
	}
}

function renderWordCloud(pairs) {
	const canvas = document.getElementById("wordcloud");
	if (!canvas) return false;
	if (typeof window.WordCloud !== "function") return false;
	canvas.hidden=false;
 const rect = canvas.getBoundingClientRect();
	const ratio = window.devicePixelRatio || 1;
	canvas.width = rect.width * ratio;
	canvas.height = rect.height * ratio;
	const ctx = canvas.getContext("2d");
	ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
	const max = pairs.length ? Math.max(...pairs.map(([, w]) => w)) : 1;
	const list = pairs.map(([t, w]) => [
		t,
		Math.max(8, Math.round(8 + 40 * (w / max))),
	]);
	const palette = ["#fbbf24", "#2dd4bf", "#f472b6", "#a78bfa", "#67e8f9"];
	WordCloud(canvas, {
		list,
		gridSize: Math.round(8 * ratio),
		shrinkToFit: true,
		drawOutOfBound: false,
		backgroundColor: "transparent",
		origin: [rect.width / 2, rect.height / 2],
		color: () => palette[Math.floor(Math.random() * palette.length)],
	});
	return true;
}


const topics=document.querySelector("#topics");
function buildAndRenderCloudFrom(items) {
const pairs=topN(computeFrequencies(buildCorpus(items)),60);
renderTopTerms(TOP_TERMS_OL,pairs);
topics.hidden=!pairs.length;
topics.ontoggle=()=>{
if(topics.open) document.querySelector("#wordcloud").hidden=!renderWordCloud(pairs);
};
if(topics.open) topics.ontoggle();
}
document.querySelectorAll(".area").forEach(link=>link.addEventListener("click",()=>{
paperQuery.value="";
document.querySelector('[data-filter="'+link.dataset.area+'"]').click();
}));
/* --------------------------------------------------------------------------
   Init data loaders
   -------------------------------------------------------------------------- */
(async () => {
const live = trySemanticScholar().catch(()=>{_authorDataResolve(null);return [];});
const selected=(await tryLocalPublicationsJson().catch(()=>[])).map(p=>({...p,selected:true}));
if(selected.length)renderPublications(selected);
else document.querySelector('[data-filter="all"]').click();
const recent=await live;
const titles=new Set(selected.map(p=>p.title.toLowerCase()));
if(recent.length){
const combined=[...selected,...recent.filter(p=>!titles.has(p.title.toLowerCase()))];
if(paperArea==="selected" && selected.length){
 indexedPapers=combined.sort((a,b)=>b.year-a.year);
 buildAndRenderCloudFrom(indexedPapers);
}else renderPublications(combined);
}
if(!selected.length&&!recent.length) STATUS.textContent="Index unavailable. Visit Google Scholar for the full list.";
})();

(async () => {
	try {
		if (GH_STATUS) GH_STATUS.textContent = "Loading repositories...";
		const repos = await tryGitHubAPI();
		renderRepos(repos);
		try {
			const cached = JSON.parse(
				localStorage.getItem("github_repos_v1") || "null",
			);
			if (GH_STATUS)
				GH_STATUS.textContent = cached ? "Loaded (cached)" : "Loaded";
		} catch {
			/* ignore */
		}
	} catch (e) {
		console.log("GitHub API failed:", e.message);
		if (GH_STATUS) {
			GH_STATUS.textContent = "Temporarily unavailable";
			GH_STATUS.className = GH_STATUS.className.replace(
				"text-slate-500",
				"text-orange-600",
			);
		}

}
})();
(function initPartnershipsMap() {
	const map = document.getElementById("partnership-map");
	const legend = document.getElementById("globe-legend");
	if (!map || !legend) return;

	const HUB_ID = "ufsc";
	const institutions = [
		{
			id: "ufsc",
			name: "UFSC",
			place: "Florianópolis, Brasil",
			lat: -27.6,
			lon: -48.55,
			color: "#fbbf24",
			hub: true,
		},
		{
			id: "utfpr",
			name: "UTFPR",
			place: "Curitiba, Brasil",
			lat: -25.43,
			lon: -49.27,
			color: "#2dd4bf",
		},
		{
			id: "ufscar",
			name: "UFSCar",
			place: "São Carlos, Brasil",
			lat: -22.02,
			lon: -47.89,
			color: "#2dd4bf",
		},
		{
			id: "udesc",
			name: "UDESC",
			place: "Joinville, Brasil",
			lat: -26.3,
			lon: -48.85,
			color: "#2dd4bf",
		},
		{
			id: "isel",
			name: "ISEL",
			place: "Lisboa, Portugal",
			lat: 38.75,
			lon: -9.15,
			color: "#a78bfa",
		},
		{
			id: "salamanca",
			name: "U. Salamanca",
			place: "Salamanca, Espanha",
			lat: 40.96,
			lon: -5.66,
			color: "#a78bfa",
		},
		{
			id: "regina",
			name: "U. Regina",
			place: "Regina, Canadá",
			lat: 50.45,
			lon: -104.62,
			color: "#f472b6",
		},
	];

	const hub = institutions.find((d) => d.id === HUB_ID);
	const svgNS = "http://www.w3.org/2000/svg";
	const make = (tag, attrs, parent = map) => {
		const el = document.createElementNS(svgNS, tag);
		for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
		parent.appendChild(el);
		return el;
	};
	// Equirectangular projection: every institution stays visible at once.
	const project = (lat, lon) => ({ x: 30 + ((lon + 180) / 360) * 940, y: 25 + ((90 - lat) / 180) * 470 });
	const grid = make("g", { class: "map-grid" });
	for (let lat = -60; lat <= 60; lat += 30) {
		const a = project(lat, -180), b = project(lat, 180);
		make("path", { d: `M${a.x},${a.y}L${b.x},${b.y}` }, grid);
	}
	for (let lon = -150; lon <= 150; lon += 30) {
		const a = project(85, lon), b = project(-85, lon);
		make("path", { d: `M${a.x},${a.y}L${b.x},${b.y}` }, grid);
	}
	const land = make("g", { class: "map-land" });
	for (const polygon of window.WORLD_LAND || []) {
		// Break at the antimeridian so the coast never cuts across the map.
		let d = "", previousLon = null, crossesSeam = false;
		for (const [lon, lat] of polygon) {
			const p = project(lat, lon);
			const seam = previousLon !== null && Math.abs(lon - previousLon) > 180;
			crossesSeam ||= seam;
			d += `${previousLon === null || seam ? "M" : "L"}${p.x.toFixed(2)},${p.y.toFixed(2)}`;
			previousLon = lon;
		}
		if (!crossesSeam) d += "Z";
		make("path", { d, ...(crossesSeam ? { fill: "none" } : {}) }, land);
	}
	const routes = make("g", {});
	const source = project(hub.lat, hub.lon);
	for (const d of institutions.filter((d) => !d.hub)) {
		const target = project(d.lat, d.lon);
		const lift = Math.max(18, Math.hypot(target.x - source.x, target.y - source.y) * .25);
		make("path", {
			d: `M${source.x},${source.y}Q${(source.x + target.x) / 2},${Math.min(source.y, target.y) - lift} ${target.x},${target.y}`,
			class: "map-route", stroke: d.color, "data-institution": d.id,
		}, routes);
	}
	// Callouts separate nearby Brazilian and Iberian institutions.
	const offsets = { ufsc: [30, 50], utfpr: [-100, 10], ufscar: [30, -20], udesc: [-100, 35], isel: [25, 18], salamanca: [25, -18], regina: [-20, -20] };
	const pins = make("g", {});
	for (const d of institutions) {
		const p = project(d.lat, d.lon);
		const group = make("g", { class: "map-pin", "data-institution": d.id }, pins);
		const title = make("title", {}, group); title.textContent = `${d.name} — ${d.place}`;
		make("circle", { cx: p.x, cy: p.y, r: d.hub ? 11 : 8, stroke: d.color, class: "map-pin-halo" }, group);
		make("circle", { cx: p.x, cy: p.y, r: d.hub ? 4.5 : 3, fill: d.color }, group);
		const [dx, dy] = offsets[d.id];
		make("path", { d: `M${p.x},${p.y}L${p.x + dx},${p.y + dy}`, class: "map-label-leader" }, group);
		const label = make("text", { x: p.x + dx + (dx < 0 ? -5 : 5), y: p.y + dy + 4, "text-anchor": dx < 0 ? "end" : "start", class: "map-label" }, group);
		label.textContent = d.name;
	}
	legend.innerHTML = institutions.map((d) => `
		<li class="globe-legend-item${d.hub ? " is-hub" : ""}">
			<button type="button" class="map-institution" data-institution="${d.id}" aria-pressed="false">
				<span class="globe-legend-dot" style="background:${d.color}" aria-hidden="true"></span>
				<span><span class="globe-legend-name">${d.name}${d.hub ? " / hub" : ""}</span><span class="globe-legend-place">${d.place}</span></span>
			</button>
		</li>`).join("");
	legend.addEventListener("click", (event) => {
		const button = event.target.closest("button[data-institution]");
		if (!button) return;
		const id = button.dataset.institution;
		const active = button.getAttribute("aria-pressed") !== "true";
		legend.querySelectorAll("button").forEach((el) => el.setAttribute("aria-pressed", String(active && el === button)));
		map.querySelectorAll("[data-institution]").forEach((el) => {
			el.classList.toggle("is-highlighted", active && (el.dataset.institution === id || (id === HUB_ID && el.classList.contains("map-route"))));
		});
	});
})();
