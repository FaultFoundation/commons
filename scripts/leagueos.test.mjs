import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve, dirname } from 'node:path';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
const require=createRequire(import.meta.url), root=resolve(import.meta.dirname,'..');
const cache=new Map();
const mocks=new Map();
async function enrich(rows) {
 mocks.set('@/lib/db',{getDb:()=>({select:()=>({from:()=>({})}),batch:async()=>[[],[],[]]})});
 mocks.set('@/db/schema',{});
 try {return await load('@/lib/discovery').enrichDiscovery(rows);} finally {mocks.delete('@/lib/db');mocks.delete('@/db/schema');}
}
test('Series page includes LeagueOS',async()=>{
 const rows=JSON.parse(readFileSync(resolve(root,'scripts/fixtures/leagueos-series-1100.json'),'utf8')).filter(t=>t.organizer==='NECC');
 const entries=await enrich(rows.map(t=>({...t,status:'completed'})));
 const wrapper=({children})=>React.createElement('div',null,children);
 mocks.set('@/lib/session',{getSessionCached:async()=>({user:{id:'test'}})});
 mocks.set('@/lib/tournament-entries',{loadTournamentEntries:async()=>entries});
 mocks.set('@/components/dashboard/SetupBanner',{SetupBanner:()=>null});
 mocks.set('@/components/dashboard/bubbles/Bubble',{Bubble:wrapper});
 mocks.set('@/components/dashboard/tournaments/TournamentList',{...load('@/components/dashboard/tournaments/TournamentList'),TournamentCards:()=>null});
 mocks.set('@/components/dashboard/series/SeriesList',{SeriesList:({tournaments})=>{ assert.equal(tournaments.length,entries.length); return null; }});
 try {
  const page=await load('@/app/(dashboard)/series/page').default();
  const html=renderToStaticMarkup(page);
  assert.equal((html.match(/class="ff-tcard ff-scard"/g)??[]).length,0);
  assert.equal((html.match(/>Concluded</g)??[]).length,0);
 } finally {mocks.clear();cache.clear();}
});
test('NECC has one league card while season identities remain available',async()=>{
 const rows=JSON.parse(readFileSync(resolve(root,'scripts/fixtures/leagueos-series-1100.json'),'utf8')).filter(t=>t.organizer==='NECC');
 const tournaments=await enrich(rows.map(t=>({...t,status:'completed'})));
 const html=renderSeries(tournaments);
 assert.equal((html.match(/class="ff-tcard ff-scard"/g)??[]).length,1);
 assert.match(html,/318 tournaments/);
 assert.match(html,/>Concluded</);
 assert.ok(html.includes(encodeURIComponent(tournaments[0].discovery.providerParentId)));
 assert.equal(new Set(tournaments.map(t=>t.discovery.seriesId).filter(Boolean)).size,12);
});
test('screenshot leagues group across roster sizes, tiers and seasons without merging provider identities',async()=>{
 const rows=JSON.parse(readFileSync(resolve(root,'scripts/fixtures/leagueos-series-1100.json'),'utf8'))
  .filter(t=>['Esports Ohio','Indiana Esports Network'].includes(t.organizer));
 const tournaments=await enrich(rows.map(t=>({...t,status:'registration'})));
 const html=renderSeries(tournaments);
 assert.equal((html.match(/class="ff-tcard ff-scard"/g)??[]).length,2);
 assert.match(html,/>Esports Ohio</);assert.match(html,/>Indiana Esports Network</);
 assert.doesNotMatch(html,/ff-tcard__title[^>]*>[^<]*(?:Varsity|Club|2v2|3v3)/);
 const {leagueosSections,leagueosGroup}=load('@/lib/leagueos-groups');
 const ohio=leagueosSections(tournaments.filter(t=>t.organizer==='Esports Ohio'));
 const sponsored=ohio.find(s=>s.name==='2026–2027 · Sponsored Season');
 assert.equal(sponsored.tournaments.length,7);
 assert.ok(sponsored.tournaments.some(t=>t.name.includes('(2v2)')));
 assert.ok(sponsored.tournaments.some(t=>t.name.includes('(3v3)')));
 const indiana=leagueosSections(tournaments.filter(t=>t.organizer==='Indiana Esports Network'));
 const ihsen=indiana.find(s=>s.name==='2026–2027 · IHSEN');
 assert.equal(ihsen.tournaments.length,10);
 assert.ok(ihsen.tournaments.some(t=>t.name.includes('Club')));
 assert.ok(ihsen.tournaments.some(t=>t.name.includes('Varsity')));
 assert.ok(indiana.some(s=>s.name==='Fall 2026 · IMSEN'));
 assert.equal(ohio.reduce((n,s)=>n+s.tournaments.length,0)+indiana.reduce((n,s)=>n+s.tournaments.length,0),tournaments.length);
 const a=tournaments[0];
 const {matchesDiscovery,EMPTY_FILTERS}=load('@/lib/discovery-shared');
 assert.equal(matchesDiscovery(a,{...EMPTY_FILTERS,following:true},[leagueosGroup(a).id],Date.now()),true);
 assert.notEqual(leagueosGroup(a).id,leagueosGroup({...a,discovery:{...a.discovery,providerParentId:'series:leagueos:another'}}).id);
 const {LeagueCompetitions}=load('@/components/dashboard/series/LeagueCompetitions');
 const detail=renderToStaticMarkup(React.createElement(LeagueCompetitions,{tournaments:ihsen.tournaments}));
 assert.match(detail,/<summary>/);assert.match(detail,/IHSEN/);
 assert.match(detail,/Varsity/);assert.match(detail,/Club/);
});
test('active leagues sort ahead of concluded groups, and one tournament is never listed as a league',()=>{
 // Two tournaments each: a league or series is at least two (SeriesList, MIN_TOURNAMENTS).
 const t=(id,name,status)=>[1,2].map(n=>({id:`${id}:${n}`,name,status,startsAt:null,endsAt:null,discovery:{seriesId:id,seriesName:name}}));
 const alone=(id,name,status,extra={})=>({id:`${id}:only`,name,status,startsAt:null,endsAt:null,discovery:{seriesId:id,seriesName:name},...extra});
 const html=renderSeries([
  ...t('series:competition:old','A concluded league 2025','cancelled'),
  ...t('series:competition:new','Z active league 2026','active'),
  ...t('series:competition:startgg','start.gg archive 2025','completed'),
  ...t('series:competition:faceit','FACEIT archive 2025','completed'),
  ...t('series:competition:challonge','Challonge archive 2025','completed'),
  alone('series:tournament:solo','Inferred singleton','completed'),
  // Neither a season in its name nor being a LeagueOS league makes one
  // tournament a league.
  alone('series:competition:named','Lone Season 2026','active'),
  alone('series:leagueos:solo','ignored','active',{source:'leagueos',sourceTournamentId:'solo:e1',organizer:'Lone LeagueOS League'}),
 ]);
 assert.ok(html.indexOf('Z active league')<html.indexOf('A concluded league'));
 assert.match(html,/>Concluded</);
 assert.equal((html.match(/class="ff-tcard ff-scard"/g)??[]).length,5);
 assert.doesNotMatch(html,/Inferred singleton|Lone Season 2026|Lone LeagueOS League/);
});
test('start.gg series cards use competition names when the owner name is missing',async()=>{
 const rows=JSON.parse(readFileSync(resolve(root,'scripts/fixtures/provider-parents-3610.json'),'utf8')).filter(t=>t.organizerUrl?.endsWith('/8763a415'));
 const tournaments=await enrich(rows.map(t=>({...t,status:'completed'})));
 const html=renderSeries(tournaments);
 assert.match(html,/Wednesday my Dudes/);
 assert.doesNotMatch(html,/>start.gg organizer/);
 assert.ok(tournaments.every(t=>t.discovery.providerParentId==='series:startgg:owner:8763a415'));
});
function renderSeries(tournaments, view = 'all', games = []) {
 const modulePath=resolve(root,'components/dashboard/series/SeriesList.tsx');
 cache.delete(modulePath);
 mocks.set('@/lib/view-state',{usePersistentState:(key,fallback)=>[
  key==='tournaments:list'?{...fallback,view,games}:fallback,()=>{},true
 ]});
 try {
  const {SeriesList}=load('@/components/dashboard/series/SeriesList');
  return renderToStaticMarkup(React.createElement(SeriesList,{tournaments}));
 } finally {mocks.delete('@/lib/view-state');cache.delete(modulePath);}
}
test('All, Active and Concluded partition series across providers, judged by what matches the filter',()=>{
 const now=Date.now();
 const event=(id,series,status,source,game='Overwatch',endsAt=null)=>({id,name:series,status,source,game,endsAt,
  discovery:{seriesId:'series:competition:'+series,seriesName:series}});
 const rows=[
  event('a','Archive 2025','completed','startgg'),event('a2','Archive 2025','completed','startgg'),
  event('b','Cancelled 2025','cancelled','faceit'),event('b2','Cancelled 2025','cancelled','faceit'),
  // A scraped tournament past its end date is over whatever its status says.
  event('c','Ended 2025','registration','leagueos','Overwatch',now-86400000),event('c2','Ended 2025','registration','leagueos','Overwatch',now-86400000),
  // Overwatch is over, Valorant still runs.
  event('d','Mixed 2026','completed','leagueos'),
  event('e','Mixed 2026','active','leagueos','VALORANT'),
  event('f','Upcoming 2027','registration','startgg','Overwatch',now+86400000),event('f2','Upcoming 2027','registration','startgg','Overwatch',now+86400000),
 ];
 const count=html=>(html.match(/class="ff-tcard ff-scard"/g)??[]).length;
 // Nothing filtered: a league is judged whole.
 assert.equal(count(renderSeries(rows,'all')),5);
 const active=renderSeries(rows,'active');
 assert.equal(count(active),2);
 assert.match(active,/Mixed 2026/);assert.match(active,/Upcoming 2027/);
 assert.match(active,/1 of 2 concluded/);
 assert.doesNotMatch(active,/Archive 2025|Cancelled 2025|Ended 2025/);
 const concluded=renderSeries(rows,'concluded');
 assert.equal(count(concluded),3);
 assert.doesNotMatch(concluded,/Mixed 2026|Upcoming 2027/);
 assert.match(concluded,/All<span class="ff-fcount">5</);assert.match(concluded,/Active<span class="ff-fcount">2</);assert.match(concluded,/Concluded<span class="ff-fcount">3</);
 // Overwatch: Mixed 2026's Overwatch tournament is over, so it is not an
 // active Overwatch league though its Valorant season still runs. A view
 // that asks for finished tournaments shows it.
 const owActive=renderSeries(rows,'active',['Overwatch']);
 assert.equal(count(owActive),1);
 assert.match(owActive,/Upcoming 2027/);assert.doesNotMatch(owActive,/Mixed 2026/);
 assert.match(owActive,/All<span class="ff-fcount">5</);assert.match(owActive,/Active<span class="ff-fcount">1</);assert.match(owActive,/Concluded<span class="ff-fcount">4</);
 const owConcluded=renderSeries(rows,'concluded',['Overwatch']);
 assert.equal(count(owConcluded),4);
 assert.match(owConcluded,/Mixed 2026/);
 // Valorant: only Mixed 2026 runs it, and it is running.
 const valorant=renderSeries(rows,'active',['VALORANT']);
 assert.equal(count(valorant),1);
 assert.match(valorant,/Mixed 2026/);
 assert.equal(count(renderSeries(rows,'concluded',['VALORANT'])),0);
});
function load(name, parent=root) {
 if(mocks.has(name)) return mocks.get(name);
 if(name==='next/navigation') return {useRouter:()=>({refresh(){}}),usePathname:()=>'/series/',useSearchParams:()=>new URLSearchParams()};
 if(!name.startsWith('@/') && !name.startsWith('.')) return require(name);
 const base=name.startsWith('@/') ? resolve(root,name.slice(2)) : resolve(parent,name);
 const path=['.ts','.tsx'].map(ext=>base+ext).find(existsSync);
 if(!path) throw new Error(`Missing test module: ${base}`);
 if(cache.has(path)) return cache.get(path).exports;
 const module={exports:{}};cache.set(path,module);
 const code=ts.transpileModule(readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
 runInNewContext(code,{module,exports:module.exports,require:n=>load(n,dirname(path)),console,URL,URLSearchParams,Date,Intl,setTimeout,clearTimeout});
 return module.exports;
}
test('LeagueOS provider uses supplied logo and appears on general surfaces',()=>{
 const {sourceKey,SourceLogo}=load('@/components/brand/SourceLogo');
 assert.equal(sourceKey('leagueos'),'leagueos');
 const html=renderToStaticMarkup(React.createElement(SourceLogo,{source:'leagueos'}));
 assert.match(html,/\/brand\/sources\/leagueos.svg/);assert.match(html,/aria-label="LeagueOS"/);
 const {withoutDiscordSourced}=load('@/lib/tournaments-shared');
 assert.equal(withoutDiscordSourced([{source:'leagueos'},{source:'discord'},{source:'faceit'}]).map(t=>t.source).join(','),'leagueos,faceit');
});
test('stored leagues: the cards say League, Series or Circuit, and a circuit takes nothing out of its league',()=>{
 const {applyStoredLeagues}=load('@/lib/stored-leagues-shared');
 const facts=(over={})=>({audience:'open',venue:'online',competition:'tournament',organizationId:null,seriesId:null,featured:false,reasons:[],reviewed:false,...over});
 const row=(id,source,sid,name,over={})=>({id,name,status:'completed',source,sourceTournamentId:sid,game:'Overwatch',endsAt:null,discovery:facts(over)});
 const stored={
  leagues:new Map([['lg_bsb',{tag:'series',name:'Bay State Beatdown'}],['lg_pro',{tag:'league',name:'Owner Pro League'}],['lg_tour',{tag:'circuit',name:'World Tour 2026'}],['lg_one',{tag:'circuit',name:'One Stop Tour'}]]),
  tournaments:new Map([['startgg:1','lg_bsb'],['startgg:2','lg_bsb'],['faceit:8','lg_pro'],['faceit:9','lg_pro']]),
  stops:new Map([['startgg:1',['lg_tour']],['startgg:2',['lg_tour','lg_one']],['startgg:7',['lg_tour']]]),
 };
 const rows=applyStoredLeagues([
  // The title inference had these as two groups and a lone "league".
  row('startgg:1','startgg','1','Bay State Beatdown 21',{seriesId:'series:old-a',seriesName:'Bay State Beatdown 21'}),
  row('startgg:2','startgg','2','Bay State Beatdown #22: Holiday Bash',{seriesId:'series:old-b',seriesName:'Bay State Beatdown #22: Holiday Bash'}),
  row('faceit:8','faceit','8','Owner Pro League Week 1'),
  row('faceit:9','faceit','9','Owner Pro League Week 2'),
  row('startgg:7','startgg','7','Lone Major'),
  row('startgg:5','startgg','5','Summer League Finals',{seriesId:'series:tournament:startgg:5',seriesName:'Summer League Finals'}),
 ],stored);
 const html=renderSeries(rows);
 const cards=[...html.matchAll(/class="ff-scard__kind[^"]*">([^<]+)<[\s\S]*?class="ff-tcard__title">([^<]+)<[\s\S]*?class="ff-tcard__meta">([^<]+)</g)].map(m=>[m[1],m[2],m[3].replace(/&middot;|·/g,'·')]);
 assert.deepEqual(cards,[
  ['Series','Bay State Beatdown','2 tournaments'],
  ['League','Owner Pro League','2 tournaments'],
  // Three stops, one league: the lone stop is a stop and in no league.
  ['Circuit','World Tour 2026','1 league · 3 tournaments'],
 ]);
 // One stop is not a circuit, and one tournament is not a league.
 assert.doesNotMatch(html,/One Stop Tour|Summer League Finals|Lone Major/);
 assert.match(html,/ff-scard__kind--league/);assert.match(html,/ff-scard__kind--circuit/);
 assert.ok(html.includes('/tournaments/discovery/'+encodeURIComponent('league:lg_bsb')));
 assert.ok(html.includes('/tournaments/discovery/'+encodeURIComponent('league:lg_tour')));
 // The pills count leagues and series; the circuit is not one of them.
 assert.match(html,/2 leagues &amp; series/);
});
test('LeagueOS overview keeps stage positions out of the overall podium',()=>{
 const {ExternalTournamentView}=load('@/components/dashboard/tournaments/ExternalTournamentView');
 const tournament={id:'leagueos:league:event',source:'leagueos',name:'NECC Spring',game:'Overwatch',status:'completed',startAt:new Date(100000),endAt:new Date(200000),numAttendees:2,bannerUrl:null,url:'https://necc.leagueos.gg/schedule/overwatch/event/standings',description:'About the event',contact:null,contactType:null,streamUrl:null,registrationClosesAt:null,prizePool:null,videoUrl:null,organizer:'NECC',organizerUrl:'https://necc.leagueos.gg',links:[],images:[],aboutLayout:[],events:[{id:'stage',name:'Division 1',state:'completed',numEntrants:2,matches:[],standings:[{entrantName:'School',entrantLogoUrl:null,entrantSchool:null,isTeam:true,placement:1}]}]};
 const html=renderToStaticMarkup(React.createElement(ExternalTournamentView,{tournament,shareUrl:'https://example.test',shareMessage:'NECC'}));
 assert.match(html,/View on LeagueOS/);assert.match(html,/About the event/);
 assert.doesNotMatch(html,/aria-label="Top finishers"/);
 // The refresh indicator appears only once the script runs, so the HTML a
 // search engine indexes (the page is public) never says it is loading.
 assert.doesNotMatch(html,/(?:Updating|Loading|Checking)[^<"]*…/);
});
test('the after-paint refresh mounts for every visitor unless the scraper just read the tournament',()=>{
 const modulePath=resolve(root,'components/dashboard/tournaments/ExternalTournamentView.tsx');
 cache.delete(modulePath);
 mocks.set('@/components/dashboard/tournaments/ExternalTournamentRefresh',{ExternalTournamentRefresh:({id})=>React.createElement('i',{'data-refresh':id})});
 try {
  const {ExternalTournamentView}=load('@/components/dashboard/tournaments/ExternalTournamentView');
  const base={id:'faceit:abc',source:'faceit',name:'Cup',game:'Overwatch',status:'active',startAt:null,endAt:null,numAttendees:8,bannerUrl:null,url:'https://faceit.test',description:null,links:[],images:[],aboutLayout:[],events:[]};
  // No session is passed to the view at all: it has no "signed in" to check.
  const render=extra=>renderToStaticMarkup(React.createElement(ExternalTournamentView,{tournament:{...base,...extra},shareUrl:'https://example.test',shareMessage:'Cup'}));
  assert.match(render({}),/data-refresh="faceit:abc"/,'a hand-built or pre-0019 detail has no refreshedAt');
  assert.match(render({refreshedAt:null}),/data-refresh="faceit:abc"/);
  assert.match(render({refreshedAt:new Date(Date.now()-10*60*1000)}),/data-refresh="faceit:abc"/);
  // Inside the scraper's shortest lease it would answer "fresh" unasked.
  assert.doesNotMatch(render({refreshedAt:new Date(Date.now()-30*1000)}),/data-refresh/);
 } finally { mocks.clear();cache.delete(modulePath); }
});
test('standings show the provider record columns only where a row has one',()=>{
 const {StandingsTable}=load('@/components/dashboard/tournaments/StandingsTable');
 const row=(entrantName,placement,record)=>({entrantName,entrantLogoUrl:null,placement,record});
 const cells=html=>[...html.matchAll(/<t[hd][^>]*>(.*?)<\/t[hd]>/g)].map(m=>m[1].replace(/<[^>]+>/g,''));
 const full={wins:5,losses:1,gameWins:11,gameLosses:4};
 const recorded=renderToStaticMarkup(React.createElement(StandingsTable,{showPlace:true,rows:[
  row('Gold',1,full),row('Blue',2,{wins:4,losses:2,gameWins:null,gameLosses:null}),row('Late',3,null)]}));
 assert.deepEqual(cells(recorded),['#','Entrant','W','L','Maps','1st','Gold','5','1','11–4','2nd','Blue','4','2','—','3rd','Late','—','—','—']);
 // Match records without map counts: no Maps column of dashes.
 const matchesOnly=renderToStaticMarkup(React.createElement(StandingsTable,{showPlace:true,rows:[row('Gold',1,{wins:5,losses:1,gameWins:null,gameLosses:null})]}));
 assert.deepEqual(cells(matchesOnly),['#','Entrant','W','L','1st','Gold','5','1']);
 // No record anywhere (start.gg, FACEIT, a bracket-derived table): as before.
 const plain=renderToStaticMarkup(React.createElement(StandingsTable,{showPlace:true,rows:[row('Gold',1,null),{entrantName:'Blue',entrantLogoUrl:null,placement:1}]}));
 assert.deepEqual(cells(plain),['#','Entrant','1st – 2nd','Gold','Blue']);
 // An unplaced roster that has records keeps its missing rank column.
 const unplaced=renderToStaticMarkup(React.createElement(StandingsTable,{showPlace:false,rows:[row('Gold',null,full)]}));
 assert.deepEqual(cells(unplaced),['Entrant','W','L','Maps','Gold','5','1','11–4']);
});
test('LeagueOS artwork repairs cached league URLs and preserves other artwork',()=>{
 const {normalizeTournamentArtwork,TournamentBannerImage}=load('@/components/dashboard/tournaments/TournamentBannerImage');
 const old='https://images.leagueos.gg/leagues/9j5dg7arx9duozny51fhx1p9r/6514260f75e117fcf6f5b429';
 const fixed=old.replace('/leagues/','/league/');
 assert.equal(normalizeTournamentArtwork(old),fixed);
 for(const url of [fixed,'https://images.leagueos.gg/seasons/event/banner','https://example.com/leagues/a/b']) assert.equal(normalizeTournamentArtwork(url),url);
 assert.match(renderToStaticMarkup(React.createElement(TournamentBannerImage,{url:old})),/src="https:\/\/images.leagueos.gg\/league\//);
 assert.equal(renderToStaticMarkup(React.createElement(TournamentBannerImage,{url:null})), '');
});
test('sparse LeagueOS round robin keeps its matrix without inventing pools',()=>{
 const fixture=JSON.parse(readFileSync(resolve(root,'scripts/fixtures/wrmsec-preseason.json'),'utf8'));
 const {RoundRobinView}=load('@/components/dashboard/tournaments/RoundRobinView');
 const {StageTabs}=load('@/components/dashboard/tournaments/StageTabs');
 const {rrGroupsFromExternal}=load('@/lib/round-robin-shared');
 const events=fixture.events.map(e=>({...e,matches:e.matches.map(m=>({...m,scheduledAt:m.scheduledAt?new Date(m.scheduledAt):null}))}));
 const tabs=events.map(e=>({key:e.id,label:e.name,node:React.createElement(RoundRobinView,{groups:rrGroupsFromExternal([e])})}));
 const html=renderToStaticMarkup(React.createElement(StageTabs,{tabs}));
 for(const e of events) assert.ok(html.includes(e.name));
 assert.match(html,/Round Robin Matrix/);
 assert.match(html,/Truman Middle School \(black\)/);
 assert.doesNotMatch(html,/Complete Graph|Pool 1/);
 const many=renderToStaticMarkup(React.createElement(StageTabs,{tabs:Array.from({length:12},(_,i)=>({key:String(i),label:`Division ${i+1}`,node:null}))}));
 assert.match(many,/<select/);assert.equal((many.match(/<option/g)??[]).length,12);
});
test('external tournament host preserves all five WRMSEC stage names',()=>{
 const fixture=JSON.parse(readFileSync(resolve(root,'scripts/fixtures/wrmsec-preseason.json'),'utf8'));
 const events=fixture.events.map(e=>({...e,matches:e.matches.map(m=>({...m,scheduledAt:m.scheduledAt?new Date(m.scheduledAt):null}))}));
 const modulePath=resolve(root,'components/dashboard/tournaments/ExternalTournamentView.tsx');
 cache.delete(modulePath);
 mocks.set('@/components/dashboard/tournaments/TournamentChrome',{TournamentChrome:({tabs})=>tabs.find(t=>t.id==='bracket').node});
 try {
  const {ExternalTournamentView}=load('@/components/dashboard/tournaments/ExternalTournamentView');
  const tournament={id:'wrmsec-preview',source:'leagueos',name:fixture.name,game:'Rocket League',status:'active',startAt:null,endAt:null,numAttendees:20,bannerUrl:null,url:'https://wrmsec.leagueos.gg',description:null,links:[],images:[],aboutLayout:[],events};
  const html=renderToStaticMarkup(React.createElement(ExternalTournamentView,{tournament,shareUrl:'https://example.test',shareMessage:fixture.name}));
  for (const e of events) assert.ok(html.includes(e.name),e.name);
  assert.equal((html.match(/role="tab"/g)??[]).length,5);
  assert.match(html,/Round Robin Matrix/);
  assert.doesNotMatch(html,/Pool 1/);
 } finally { mocks.clear();cache.delete(modulePath); }
});
test('SSBU retains 277 public matches, one playoff bracket and chronological stage order',()=>{
 const fixture=JSON.parse(readFileSync(resolve(root,'scripts/fixtures/wrmsec-ssbu.json'),'utf8'));
 const events=fixture.events.map(e=>({...e,matches:e.matches.map(m=>({...m,scheduledAt:m.scheduledAt?new Date(m.scheduledAt):null}))}));
 assert.equal(events.reduce((n,e)=>n+e.matches.length,0),277);
 const playoffs=events.find(e=>e.name==='Playoff Bracket');
 assert.equal(playoffs.matches.filter(m=>m.round==='Third-place match').length,1);
 const {ExternalBracket}=load('@/components/dashboard/tournaments/ExternalBracket');
 const bracket=renderToStaticMarkup(React.createElement(ExternalBracket,{events:[playoffs],source:'leagueos'}));
 assert.doesNotMatch(bracket,/Pool 1|Pool 2/);assert.match(bracket,/Third-place match/);
 const modulePath=resolve(root,'components/dashboard/tournaments/ExternalTournamentView.tsx');
 const tournament={id:'ssbu-test',source:'leagueos',name:fixture.name,game:'Super Smash Bros. Ultimate',status:'completed',startAt:null,endAt:null,numAttendees:79,bannerUrl:null,url:'https://wrmsec.leagueos.gg',description:null,links:[],images:[],aboutLayout:[],events:[events[1],events[2],events[0]]};
 for(const tab of ['overview','bracket']) {
  cache.delete(modulePath);
  mocks.set('@/components/dashboard/tournaments/TournamentChrome',{TournamentChrome:({tabs})=>tabs.find(t=>t.id===tab).node,useTournamentTabs:()=>null});
  try {
   const {ExternalTournamentView}=load('@/components/dashboard/tournaments/ExternalTournamentView');
   const html=renderToStaticMarkup(React.createElement(ExternalTournamentView,{tournament,shareUrl:'https://example.test',shareMessage:fixture.name}));
   if(tab==='overview') {assert.match(html,/Playoff Bracket · Top standings/);assert.match(html,/Season · Top standings/);}
   if(tab==='overview') {
    for (const status of ['upcoming','registration','active','cancelled']) {
     const pending=renderToStaticMarkup(React.createElement(ExternalTournamentView,{tournament:{...tournament,status},shareUrl:'https://example.test',shareMessage:fixture.name}));
     assert.doesNotMatch(pending,/· Top standings/,status);
    }
   }
   if(tab==='bracket') {assert.ok(html.indexOf('>Preseason Week 2<')<html.indexOf('>Season<'));assert.ok(html.indexOf('>Season<')<html.indexOf('>Finals<'));}
  } finally { mocks.clear();cache.delete(modulePath); }
 }
});
test('Swiss metadata keeps the rounds view and visibly identifies Swiss',()=>{
 const modulePath=resolve(root,'components/dashboard/tournaments/ExternalTournamentView.tsx');cache.delete(modulePath);
 mocks.set('@/components/dashboard/tournaments/TournamentChrome',{TournamentChrome:({tabs})=>tabs.find(t=>t.id==='bracket').node});
 try {
  const {ExternalTournamentView}=load('@/components/dashboard/tournaments/ExternalTournamentView');
  const tournament={id:'swiss-test',source:'leagueos',name:'Swiss test',game:'Rocket League',status:'active',startAt:null,endAt:null,url:'https://example.test',links:[],images:[],aboutLayout:[],events:[{id:'swiss',name:'Season',standings:[],phases:[{id:'swiss',name:'Season',bracketType:'SWISS'}],matches:[{id:'m',phaseId:'swiss',bracketType:'SWISS',entrant1Name:'A',entrant2Name:'B',scheduledAt:null}]}]};
  const html=renderToStaticMarkup(React.createElement(ExternalTournamentView,{tournament,shareUrl:'https://example.test',shareMessage:'Swiss'}));
  assert.match(html,/Swiss · Rounds and Matches/);assert.doesNotMatch(html,/Round Robin Matrix/);
 } finally {mocks.clear();cache.delete(modulePath);}
});
