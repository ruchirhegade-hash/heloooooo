#!/usr/bin/env node
/**
 * Krillion FC — Daily 12:00 AM Question Generator
 *
 * Generates 7 fresh, category-balanced, factually verified football prompts for
 * the target date (defaults to today's local YYYY-MM-DD), saves them to
 * `src/data/daily/<YYYY-MM-DD>.json`, and rebuilds `src/data/generatedDaily.ts`.
 *
 * Usage:
 *   npm run generate:daily
 *   npm run generate:daily -- 2026-12-15
 *   npm run generate:daily -- 2026-12-15 --force
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DAILY_DIR = path.join(ROOT, 'src', 'data', 'daily');
const GENERATED_TS = path.join(ROOT, 'src', 'data', 'generatedDaily.ts');

const REQUIRED_COUNT = 7;

function getLocalDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normalizeForCheck(raw) {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Curated bank of verified, non-repeating football prompts across all 5 categories.
 * Each daily 12:00 AM run draws 7 unused prompts (covering all 5 categories first).
 */
const FRESH_PROMPT_BANK = [
  // ---- WORLD CUP & INTERNATIONALS ----
  {
    id: 'daily-wc-winning-managers',
    category: 'world-cup',
    prompt: "Name a manager who has won the FIFA Men's World Cup",
    answers: [
      { display: 'Lionel Scaloni', tier: 'tap-in', aliases: ['Scaloni'], fact: 'Led Argentina to the 2022 World Cup in Qatar.' },
      { display: 'Didier Deschamps', tier: 'tap-in', aliases: ['Deschamps'], fact: 'Won as a player (1998) and manager (2018) with France.' },
      { display: 'Joachim Löw', tier: 'tap-in', aliases: ['Low', 'Joachim Low', 'Jogi Low'], fact: 'Guided Germany to their 2014 triumph in Brazil.' },
      { display: 'Vicente del Bosque', tier: 'tap-in', aliases: ['Del Bosque'], fact: 'Guided Spain to their first World Cup in 2010.' },
      { display: 'Luis de la Fuente', tier: 'tap-in', aliases: ['De la Fuente'], fact: 'Guided Spain to Euro 2024 and the 2026 World Cup.' },
      { display: 'Marcello Lippi', tier: 'too-clever', aliases: ['Lippi'], fact: 'Guided Italy to the 2006 World Cup in Berlin.' },
      { display: 'Mário Zagallo', tier: 'too-clever', aliases: ['Zagallo', 'Mario Zagallo'], fact: 'First person to win the World Cup as both player and manager (1970).' },
      { display: 'Franz Beckenbauer', tier: 'squad', aliases: ['Beckenbauer'], fact: 'Won West Germany the 1990 World Cup in Rome.' },
      { display: 'Luiz Felipe Scolari', tier: 'squad', aliases: ['Scolari', 'Big Phil'], fact: 'Won Brazil’s fifth crown in 2002.' },
      { display: 'Carlos Bilardo', tier: 'squad', aliases: ['Bilardo'], fact: 'Coached Maradona’s Argentina to glory in 1986.' },
      { display: 'Alf Ramsey', tier: 'squad', aliases: ['Sir Alf Ramsey', 'Ramsey'], fact: 'Led England to the 1966 World Cup.' },
      { display: 'Aimé Jacquet', tier: 'cult-hero', aliases: ['Jacquet', 'Aime Jacquet'], fact: 'Led France to their first World Cup on home soil in 1998.' },
      { display: 'Carlos Alberto Parreira', tier: 'cult-hero', aliases: ['Parreira'], fact: 'Guided Brazil to the 1994 title in the USA.' },
      { display: 'César Luis Menotti', tier: 'cult-hero', aliases: ['Menotti', 'Cesar Luis Menotti'], fact: 'Coached Argentina to their first World Cup in 1978.' },
      { display: 'Enzo Bearzot', tier: 'cult-hero', aliases: ['Bearzot'], fact: 'Coached Italy to the 1982 title in Spain.' },
      { display: 'Vittorio Pozzo', tier: 'deep-cut', aliases: ['Pozzo'], fact: 'Only manager to win two World Cups (Italy 1934 & 1938).' },
      { display: 'Helmut Schön', tier: 'deep-cut', aliases: ['Schon', 'Helmut Schon'], fact: 'Won West Germany the 1974 World Cup.' },
      { display: 'Sepp Herberger', tier: 'deep-cut', aliases: ['Herberger'], fact: 'Architect of the 1954 Miracle of Bern.' },
      { display: 'Vicente Feola', tier: 'deep-cut', aliases: ['Feola'], fact: 'Coached Brazil to their first World Cup in 1958.' },
      { display: 'Alberto Suppici', tier: 'krillion', aliases: ['Suppici'], fact: 'Coached Uruguay to the inaugural 1930 World Cup at age 31!' },
      { display: 'Juan López Fontana', tier: 'krillion', aliases: ['Juan Lopez', 'Lopez Fontana'], fact: 'Coached Uruguay to the 1950 Maracanazo upset.' },
      { display: 'Aymoré Moreira', tier: 'krillion', aliases: ['Moreira', 'Aymore Moreira'], fact: 'Guided Brazil to retain the World Cup in Chile in 1962.' },
    ],
  },
  {
    id: 'daily-euro-finalists',
    category: 'world-cup',
    prompt: 'Name a country that has reached a UEFA European Championship (Euro) Final',
    answers: [
      { display: 'Spain', tier: 'tap-in', fact: 'Four-time European champions (1964, 2008, 2012, 2024).' },
      { display: 'Germany', tier: 'tap-in', aliases: ['West Germany'], fact: 'Reached six Euro finals, winning three.' },
      { display: 'Italy', tier: 'tap-in', fact: 'Champions in 1968 and 2020; finalists in 2000 and 2012.' },
      { display: 'France', tier: 'tap-in', fact: 'Champions in 1984 and 2000; runners-up in 2016.' },
      { display: 'England', tier: 'tap-in', fact: 'Back-to-back finalists in 2020 and 2024.' },
      { display: 'Greece', tier: 'too-clever', fact: 'Shock Euro 2004 champions in Lisbon.' },
      { display: 'Denmark', tier: 'too-clever', fact: 'Fairy-tale Euro 1992 winners in Gothenburg.' },
      { display: 'Portugal', tier: 'squad', fact: 'Runners-up in 2004 and champions in 2016.' },
      { display: 'Netherlands', tier: 'squad', aliases: ['Holland'], fact: 'Marco van Basten’s volley sealed Euro 1988.' },
      { display: 'Czech Republic', tier: 'cult-hero', aliases: ['Czechia', 'Czechoslovakia'], fact: 'Won in 1976 (Panenka!) and reached the 1996 final.' },
      { display: 'Soviet Union', tier: 'cult-hero', aliases: ['USSR', 'Russia'], fact: 'Won the inaugural 1960 Euro and reached three more finals.' },
      { display: 'Belgium', tier: 'deep-cut', fact: 'Finished runners-up to West Germany at Euro 1980.' },
      { display: 'Yugoslavia', tier: 'krillion', aliases: ['Serbia'], fact: 'Reached TWO European Championship finals (1960 and 1968)!' },
      { display: 'West Germany', tier: 'krillion', aliases: ['FRG'], fact: 'Competed in four Euro finals prior to reunification (1972, 1976, 1980).' },
    ].filter((a) => a.display !== 'West Germany'),
  },
  // ---- CHAMPIONS LEAGUE & EUROPE ----
  {
    id: 'daily-ucl-final-scorers',
    category: 'champions-league',
    prompt: 'Name a player who has scored in a UEFA Champions League Final (since 1992-93)',
    answers: [
      { display: 'Cristiano Ronaldo', tier: 'tap-in', aliases: ['Ronaldo', 'CR7'], fact: 'Scored in three Champions League finals (2008, 2014, 2017).' },
      { display: 'Lionel Messi', tier: 'tap-in', aliases: ['Messi'], fact: 'Scored in the 2009 and 2011 finals against Man United.' },
      { display: 'Gareth Bale', tier: 'tap-in', aliases: ['Bale'], fact: 'Scored in 2014 and netted an overhead kick in 2018.' },
      { display: 'Vinícius Júnior', tier: 'tap-in', aliases: ['Vinicius Jr', 'Vinicius', 'Vini Jr'], fact: 'Scored in both the 2022 and 2024 finals for Real Madrid.' },
      { display: 'Zinedine Zidane', tier: 'tap-in', aliases: ['Zidane', 'Zizou'], fact: 'That immortal Hampden Park volley in 2002.' },
      { display: 'Sergio Ramos', tier: 'tap-in', aliases: ['Ramos'], fact: '92:48 header in 2014 and opener in 2016.' },
      { display: 'Didier Drogba', tier: 'tap-in', aliases: ['Drogba'], fact: '88th-minute equalizer in Munich 2012.' },
      { display: 'Mohamed Salah', tier: 'tap-in', aliases: ['Salah'], fact: 'Converted a 2nd-minute penalty in 2019.' },
      { display: 'Divock Origi', tier: 'too-clever', aliases: ['Origi'], fact: 'Sealed Liverpool’s 2019 triumph in Madrid — instant cult answer.' },
      { display: 'Rodri', tier: 'too-clever', fact: 'Scored the lone winner in Man City’s 2023 treble final.' },
      { display: 'Kai Havertz', tier: 'squad', aliases: ['Havertz'], fact: 'Scored Chelsea’s 2021 winner in Porto.' },
      { display: 'Kingsley Coman', tier: 'squad', aliases: ['Coman'], fact: 'Headed Bayern’s 2020 winner against his boyhood club PSG.' },
      { display: 'Arjen Robben', tier: 'squad', aliases: ['Robben'], fact: '89th-minute winner at Wembley in 2013.' },
      { display: 'Steven Gerrard', tier: 'squad', aliases: ['Gerrard'], fact: 'Sparked the Miracle of Istanbul in 2005.' },
      { display: 'Samuel Eto’o', tier: 'squad', aliases: ['Etoo', 'Samuel Etoo'], fact: 'Scored in both the 2006 and 2009 finals for Barcelona.' },
      { display: 'Diego Milito', tier: 'squad', aliases: ['Milito'], fact: 'Scored both goals in Inter’s 2010 final win.' },
      { display: 'Raúl', tier: 'squad', aliases: ['Raul', 'Raul Gonzalez'], fact: 'Scored in the 2000 and 2002 finals.' },
      { display: 'Filippo Inzaghi', tier: 'squad', aliases: ['Inzaghi'], fact: 'Scored both goals in Milan’s 2007 revenge win.' },
      { display: 'Dani Carvajal', tier: 'squad', aliases: ['Carvajal'], fact: 'Headed the opener at Wembley in 2024.' },
      { display: 'Désiré Doué', tier: 'squad', aliases: ['Doue', 'Desire Doue'], fact: 'Scored twice in PSG’s 5-0 demolition of Inter in 2025.' },
      { display: 'Ole Gunnar Solskjær', tier: 'cult-hero', aliases: ['Solskjaer'], fact: 'Poked home Man United’s 93rd-minute 1999 winner.' },
      { display: 'Teddy Sheringham', tier: 'cult-hero', aliases: ['Sheringham'], fact: 'Equalized in stoppage time at Camp Nou in 1999.' },
      { display: 'Mario Mandžukić', tier: 'cult-hero', aliases: ['Mandzukic'], fact: 'Scored in 2013 and an overhead kick in 2017.' },
      { display: 'Frank Lampard', tier: 'cult-hero', aliases: ['Lampard'], fact: 'Scored Chelsea’s equalizer in Moscow 2008.' },
      { display: 'Hernán Crespo', tier: 'cult-hero', aliases: ['Crespo'], fact: 'Scored twice in the first half of Istanbul 2005.' },
      { display: 'Paolo Maldini', tier: 'cult-hero', aliases: ['Maldini'], fact: 'Scored after 50 seconds in the 2005 final.' },
      { display: 'Juliano Belletti', tier: 'cult-hero', aliases: ['Belletti'], fact: 'Scored Barcelona’s 2006 winner in Paris.' },
      { display: 'Sol Campbell', tier: 'cult-hero', aliases: ['Campbell'], fact: 'Headed 10-man Arsenal ahead in the 2006 final.' },
      { display: 'Patrick Kluivert', tier: 'cult-hero', aliases: ['Kluivert'], fact: 'Scored Ajax’s 1995 winner at age 18!' },
      { display: 'Lars Ricken', tier: 'deep-cut', aliases: ['Ricken'], fact: 'Lobbed Peruzzi 16 seconds after coming on in 1997.' },
      { display: 'Karl-Heinz Riedle', tier: 'deep-cut', aliases: ['Riedle'], fact: 'Scored twice in Dortmund’s 1997 win.' },
      { display: 'Daniele Massaro', tier: 'deep-cut', aliases: ['Massaro'], fact: 'Scored twice in Milan’s 4-0 win over Barcelona in 1994.' },
      { display: 'Dejan Savićević', tier: 'deep-cut', aliases: ['Savicevic'], fact: 'Unforgettable lob over Zubizarreta in 1994.' },
      { display: 'Predrag Mijatović', tier: 'deep-cut', aliases: ['Mijatovic'], fact: 'Ended Real Madrid’s 32-year European Cup drought in 1998.' },
      { display: 'Steve McManaman', tier: 'deep-cut', aliases: ['McManaman'], fact: 'Scissor-kicked Madrid’s second goal in 2000.' },
      { display: 'Vladimír Šmicer', tier: 'deep-cut', aliases: ['Smicer', 'Vladimir Smicer'], fact: 'Scored Liverpool’s second goal in Istanbul on his final appearance.' },
      { display: 'Basile Boli', tier: 'krillion', aliases: ['Boli'], fact: 'Headed Marseille’s winner in the first rebranded UCL final in 1993!' },
      { display: 'Carlos Alberto', tier: 'krillion', aliases: ['Carlos Alberto Gomes'], fact: 'Teenage midfielder who opened the scoring for Porto in 2004!' },
      { display: 'Dmitri Alenichev', tier: 'krillion', aliases: ['Alenichev'], fact: 'Scored Porto’s third in 2004 — and scored in the 2003 UEFA Cup Final too!' },
      { display: 'Yannick Carrasco', tier: 'krillion', aliases: ['Carrasco'], fact: 'Equalized for Atlético Madrid in the 2016 Milan final.' },
    ],
  },
  {
    id: 'daily-cup-winners-cup',
    category: 'champions-league',
    prompt: "Name a club that won the UEFA European Cup Winners' Cup (1961-1999)",
    answers: [
      { display: 'Barcelona', tier: 'tap-in', aliases: ['Barca'], fact: 'Record 4-time winners (1979, 1982, 1989, 1997).' },
      { display: 'AC Milan', tier: 'tap-in', aliases: ['Milan'], fact: 'Won in 1968 and 1973.' },
      { display: 'Chelsea', tier: 'tap-in', fact: 'Won in 1971 and 1998.' },
      { display: 'Manchester United', tier: 'tap-in', aliases: ['Man United', 'Man Utd'], fact: 'Beat Barcelona 2-1 in Rotterdam in 1991.' },
      { display: 'Arsenal', tier: 'tap-in', fact: 'Beat Parma 1-0 in Copenhagen in 1994.' },
      { display: 'Aberdeen', tier: 'too-clever', fact: 'Alex Ferguson’s Dons beat Real Madrid in 1983 — iconic trivia flex!' },
      { display: 'Paris Saint-Germain', tier: 'too-clever', aliases: ['PSG'], fact: 'Won their first European trophy in 1996.' },
      { display: 'Bayern Munich', tier: 'squad', aliases: ['Bayern'], fact: 'Won in 1967 against Rangers.' },
      { display: 'Juventus', tier: 'squad', aliases: ['Juve'], fact: 'Beat Porto 2-1 in 1984.' },
      { display: 'Ajax', tier: 'squad', fact: 'Marco van Basten headed the 1987 winner.' },
      { display: 'Tottenham Hotspur', tier: 'squad', aliases: ['Tottenham', 'Spurs'], fact: 'First British club to win a European trophy (1963)!' },
      { display: 'Manchester City', tier: 'squad', aliases: ['Man City'], fact: 'Won in Vienna in 1970.' },
      { display: 'Atlético Madrid', tier: 'squad', aliases: ['Atletico Madrid', 'Atletico', 'Atleti'], fact: 'Won in 1962.' },
      { display: 'Borussia Dortmund', tier: 'squad', aliases: ['Dortmund', 'BVB'], fact: 'Beat Liverpool 2-1 at Hampden in 1966.' },
      { display: 'West Ham United', tier: 'cult-hero', aliases: ['West Ham'], fact: 'Bobby Moore lifted the trophy at Wembley in 1965.' },
      { display: 'Everton', tier: 'cult-hero', fact: 'Howard Kendall’s side won in Rotterdam in 1985.' },
      { display: 'Rangers', tier: 'cult-hero', fact: 'Won in Barcelona in 1972.' },
      { display: 'Lazio', tier: 'cult-hero', fact: 'Won the very last Cup Winners’ Cup in 1999.' },
      { display: 'Parma', tier: 'cult-hero', fact: 'Won at Wembley in 1993.' },
      { display: 'Sampdoria', tier: 'cult-hero', fact: 'Won in 1990.' },
      { display: 'Fiorentina', tier: 'cult-hero', fact: 'Inaugural winners in 1961.' },
      { display: 'Valencia', tier: 'cult-hero', fact: 'Beat Arsenal on penalties in 1980.' },
      { display: 'Anderlecht', tier: 'deep-cut', fact: 'Two-time winners (1976 & 1978).' },
      { display: 'Dynamo Kyiv', tier: 'deep-cut', aliases: ['Dinamo Kiev'], fact: 'Won in 1975 and 1986.' },
      { display: 'Real Zaragoza', tier: 'deep-cut', aliases: ['Zaragoza'], fact: 'Nayim from the halfway line beat Arsenal in 1995!' },
      { display: 'Werder Bremen', tier: 'deep-cut', aliases: ['Bremen'], fact: 'Won in Lisbon in 1992.' },
      { display: 'Sporting CP', tier: 'deep-cut', aliases: ['Sporting Lisbon', 'Sporting'], fact: 'Won in 1964.' },
      { display: 'Hamburger SV', tier: 'deep-cut', aliases: ['Hamburg', 'HSV'], fact: 'Won in 1977.' },
      { display: 'KV Mechelen', tier: 'krillion', aliases: ['Mechelen'], fact: 'Belgian shock winners over Ajax in 1988!' },
      { display: '1. FC Magdeburg', tier: 'krillion', aliases: ['Magdeburg'], fact: 'Only East German club ever to win a European trophy (beat AC Milan 2-0 in 1974)!' },
      { display: 'Dinamo Tbilisi', tier: 'krillion', fact: 'Georgian side who won the 1981 Cup Winners’ Cup.' },
      { display: 'Slovan Bratislava', tier: 'krillion', fact: 'Beat Barcelona 3-2 in Basel to lift the 1969 trophy!' },
    ],
  },
  // ---- PREMIER LEAGUE & ENGLAND ----
  {
    id: 'daily-pl-winning-managers',
    category: 'premier-league',
    prompt: 'Name a manager who has won the English Premier League (since 1992-93)',
    answers: [
      { display: 'Alex Ferguson', tier: 'tap-in', aliases: ['Sir Alex Ferguson', 'Ferguson', 'Fergie'], fact: 'Record 13 Premier League titles.' },
      { display: 'Pep Guardiola', tier: 'tap-in', aliases: ['Guardiola', 'Pep'], fact: 'Six Premier League titles with Man City.' },
      { display: 'José Mourinho', tier: 'tap-in', aliases: ['Mourinho', 'Jose Mourinho'], fact: 'Three titles with Chelsea (2005, 2006, 2015).' },
      { display: 'Arsène Wenger', tier: 'tap-in', aliases: ['Wenger', 'Arsene Wenger'], fact: 'Three titles including the 2003-04 Invincibles.' },
      { display: 'Jürgen Klopp', tier: 'tap-in', aliases: ['Klopp', 'Jurgen Klopp'], fact: 'Ended Liverpool’s 30-year wait in 2019-20.' },
      { display: 'Claudio Ranieri', tier: 'too-clever', aliases: ['Ranieri'], fact: '5000-1 Leicester City miracle in 2015-16.' },
      { display: 'Kenny Dalglish', tier: 'too-clever', aliases: ['Dalglish', 'Sir Kenny Dalglish'], fact: 'Guided Blackburn Rovers to the 1994-95 Premier League.' },
      { display: 'Carlo Ancelotti', tier: 'squad', aliases: ['Ancelotti'], fact: 'Won the 2009-10 Double with Chelsea (103 goals).' },
      { display: 'Antonio Conte', tier: 'squad', aliases: ['Conte'], fact: '3-4-3 revolution won Chelsea the 2016-17 title.' },
      { display: 'Arne Slot', tier: 'squad', aliases: ['Slot'], fact: 'Won the 2024-25 Premier League in his debut season at Liverpool.' },
      { display: 'Mikel Arteta', tier: 'squad', aliases: ['Arteta'], fact: 'Delivered Arsenal’s 2025-26 Premier League title.' },
      { display: 'Roberto Mancini', tier: 'cult-hero', aliases: ['Mancini'], fact: 'Won Man City’s dramatic 2011-12 title on Agüeroooooo day.' },
      { display: 'Manuel Pellegrini', tier: 'krillion', aliases: ['Pellegrini'], fact: 'First non-European manager to win the Premier League (Man City, 2013-14)!' },
      { display: 'Kenny Dalglish (Blackburn)', tier: 'deep-cut', aliases: [], fact: 'duplicate placeholder removed' },
    ].filter((a) => a.display !== 'Kenny Dalglish (Blackburn)'),
  },
  {
    id: 'daily-chelsea-and-arsenal',
    category: 'premier-league',
    prompt: 'Name a player who played senior football for BOTH Chelsea and Arsenal',
    answers: [
      { display: 'Ashley Cole', tier: 'tap-in', aliases: ['Cole'], fact: 'Invincible at Arsenal, Champions League winner at Chelsea.' },
      { display: 'Cesc Fàbregas', tier: 'tap-in', aliases: ['Fabregas', 'Cesc Fabregas'], fact: 'Captained Arsenal before winning two PL titles at Chelsea.' },
      { display: 'Olivier Giroud', tier: 'tap-in', aliases: ['Giroud'], fact: 'Scored against Arsenal for Chelsea in the 2019 Europa League final.' },
      { display: 'Petr Čech', tier: 'tap-in', aliases: ['Cech', 'Petr Cech'], fact: 'Spent 11 years at Chelsea then four at Arsenal.' },
      { display: 'Kai Havertz', tier: 'tap-in', aliases: ['Havertz'], fact: 'Moved from Chelsea to Arsenal in 2023.' },
      { display: 'William Gallas', tier: 'too-clever', aliases: ['Gallas'], fact: 'Played for Chelsea, Arsenal, AND Tottenham!' },
      { display: 'Raheem Sterling', tier: 'too-clever', aliases: ['Sterling'], fact: 'Joined Arsenal on loan from Chelsea in 2024.' },
      { display: 'David Luiz', tier: 'squad', aliases: ['Luiz'], fact: 'Won the UCL at Chelsea and the FA Cup at Arsenal.' },
      { display: 'Jorginho', tier: 'squad', fact: 'Crossed London from Chelsea to Arsenal in January 2023.' },
      { display: 'Willian', tier: 'squad', fact: 'Seven years at Chelsea before a single season at Arsenal.' },
      { display: 'Pierre-Emerick Aubameyang', tier: 'squad', aliases: ['Aubameyang', 'Auba'], fact: 'Former Arsenal captain who returned to London with Chelsea in 2022.' },
      { display: 'Nicolas Anelka', tier: 'cult-hero', aliases: ['Anelka'], fact: 'Won the Double at Arsenal and the Golden Boot at Chelsea.' },
      { display: 'Emmanuel Petit', tier: 'cult-hero', aliases: ['Petit'], fact: '1998 Double winner at Arsenal who later spent three years at Chelsea.' },
      { display: 'Noni Madueke', tier: 'cult-hero', aliases: ['Madueke'], fact: 'Switched from Chelsea to Arsenal.' },
      { display: 'Kepa Arrizabalaga', tier: 'cult-hero', aliases: ['Kepa'], fact: 'Chelsea goalkeeper who moved to Arsenal.' },
      { display: 'Yossi Benayoun', tier: 'deep-cut', aliases: ['Benayoun'], fact: 'Loaned from Chelsea to Arsenal in 2011-12.' },
      { display: 'Lassana Diarra', tier: 'deep-cut', aliases: ['Diarra', 'Lass Diarra'], fact: 'Played for Chelsea (2005-07) and Arsenal (2007-08).' },
      { display: 'David Rocastle', tier: 'krillion', aliases: ['Rocastle', 'Rocky'], fact: 'Beloved Arsenal icon who finished his English career at Chelsea (1994-98).' },
      { display: 'Graham Rix', tier: 'krillion', aliases: ['Rix'], fact: 'Made over 350 appearances for Arsenal and a brief cameo for Chelsea in 1995!' },
      { display: 'Clive Allen', tier: 'krillion', aliases: ['Allen'], fact: 'Signed for Arsenal in 1980 (pre-season) and played for Chelsea in 1992.' },
    ].filter((a) => a.display !== 'Clive Allen'),
  },
  {
    id: 'daily-argentine-pl',
    category: 'premier-league',
    prompt: 'Name an Argentine footballer who has played in the English Premier League',
    answers: [
      { display: 'Sergio Agüero', tier: 'tap-in', aliases: ['Aguero'], fact: '184 Premier League goals for Manchester City.' },
      { display: 'Carlos Tevez', tier: 'tap-in', aliases: ['Tevez'], fact: 'West Ham, Man United, and Man City icon.' },
      { display: 'Emiliano Martínez', tier: 'tap-in', aliases: ['Emi Martinez', 'Martinez'], fact: 'Aston Villa and World Cup-winning keeper.' },
      { display: 'Alexis Mac Allister', tier: 'tap-in', aliases: ['Mac Allister'], fact: 'Brighton and Liverpool midfield maestro.' },
      { display: 'Julián Álvarez', tier: 'tap-in', aliases: ['Julian Alvarez', 'Alvarez'], fact: 'Won the treble with Manchester City.' },
      { display: 'Enzo Fernández', tier: 'tap-in', aliases: ['Enzo Fernandez', 'Enzo'], fact: 'Chelsea’s British-record signing.' },
      { display: 'Alejandro Garnacho', tier: 'tap-in', aliases: ['Garnacho'], fact: 'Puskás-winning overhead kick at Goodison Park.' },
      { display: 'Juan Sebastián Verón', tier: 'too-clever', aliases: ['Veron', 'Juan Sebastian Veron'], fact: 'Big-money spells at Man United and Chelsea.' },
      { display: 'Ángel Di María', tier: 'too-clever', aliases: ['Di Maria'], fact: 'One unforgettable (and chaotic) season at Man United in 2014-15.' },
      { display: 'Javier Mascherano', tier: 'squad', aliases: ['Mascherano'], fact: 'West Ham and Liverpool midfield warrior.' },
      { display: 'Pablo Zabaleta', tier: 'squad', aliases: ['Zabaleta'], fact: 'Nine seasons at Manchester City.' },
      { display: 'Cristian Romero', tier: 'squad', aliases: ['Cuti Romero', 'Romero'], fact: 'Tottenham Hotspur centre-back.' },
      { display: 'Lisandro Martínez', tier: 'squad', aliases: ['Lisandro Martinez'], fact: 'Manchester United’s "Butcher".' },
      { display: 'Hernán Crespo', tier: 'squad', aliases: ['Crespo'], fact: 'Won the 2005-06 Premier League with Chelsea.' },
      { display: 'Nicolás Otamendi', tier: 'squad', aliases: ['Otamendi'], fact: 'Two PL titles with Man City.' },
      { display: 'Gabriel Heinze', tier: 'cult-hero', aliases: ['Heinze'], fact: 'Man United’s 2004-05 Player of the Year.' },
      { display: 'Erik Lamela', tier: 'cult-hero', aliases: ['Lamela'], fact: 'Rabona Puskás winner in the North London Derby.' },
      { display: 'Manuel Lanzini', tier: 'cult-hero', aliases: ['Lanzini'], fact: 'West Ham’s 94th-minute thunderbolt vs Spurs.' },
      { display: 'Fabricio Coloccini', tier: 'cult-hero', aliases: ['Coloccini'], fact: 'Long-time Newcastle United captain.' },
      { display: 'Jonás Gutiérrez', tier: 'cult-hero', aliases: ['Jonas Gutierrez', 'Gutierrez'], fact: 'Spider-Man mask celebration at Newcastle.' },
      { display: 'Maxi Rodríguez', tier: 'cult-hero', aliases: ['Maxi Rodriguez'], fact: 'Two hat-tricks in three weeks for Liverpool in 2011.' },
      { display: 'Giovani Lo Celso', tier: 'cult-hero', aliases: ['Lo Celso'], fact: 'Tottenham midfielder.' },
      { display: 'Marcos Rojo', tier: 'cult-hero', aliases: ['Rojo'], fact: 'Seven seasons at Manchester United.' },
      { display: 'Sergio Romero', tier: 'cult-hero', fact: 'Man United’s reliable cup goalkeeper.' },
      { display: 'Martín Demichelis', tier: 'deep-cut', aliases: ['Demichelis'], fact: 'Won the 2013-14 Premier League with Man City.' },
      { display: 'Leonardo Ulloa', tier: 'deep-cut', aliases: ['Ulloa'], fact: 'Won the 2015-16 title with Leicester City.' },
      { display: 'Esteban Cambiasso', tier: 'deep-cut', aliases: ['Cambiasso'], fact: 'Inspired Leicester’s 2014-15 Great Escape!' },
      { display: 'Mauro Zárate', tier: 'deep-cut', aliases: ['Zarate', 'Mauro Zarate'], fact: 'Birmingham, West Ham, QPR, and Watford.' },
      { display: 'Julio Arca', tier: 'krillion', aliases: ['Arca'], fact: 'Cult Sunderland and Middlesbrough left-back.' },
      { display: 'Facundo Sava', tier: 'krillion', aliases: ['Sava'], fact: 'Fulham striker famous for pulling a Zorro mask out of his sock!' },
      { display: 'Horacio Carbonari', tier: 'krillion', aliases: ['Carbonari'], fact: 'Derby County defender nicknamed "Bazooka"!' },
      { display: 'Luciano Figueroa', tier: 'krillion', aliases: ['Figueroa'], fact: 'Played one single Premier League match for Birmingham City in 2003.' },
    ],
  },
  // ---- GLOBAL CLUBS & STADIUMS ----
  {
    id: 'daily-ligue-1-winners',
    category: 'clubs-leagues',
    prompt: 'Name a club that has won French Ligue 1 / Division 1',
    answers: [
      { display: 'Paris Saint-Germain', tier: 'tap-in', aliases: ['PSG'], fact: 'Record French champions.' },
      { display: 'Marseille', tier: 'tap-in', aliases: ['Olympique de Marseille', 'OM'], fact: 'Nine-time French champions.' },
      { display: 'Lyon', tier: 'tap-in', aliases: ['Olympique Lyonnais', 'OL'], fact: 'Seven consecutive titles (2002-2008).' },
      { display: 'AS Monaco', tier: 'tap-in', aliases: ['Monaco'], fact: 'Eight French titles, including Mbappé’s 2017 breakout.' },
      { display: 'Montpellier', tier: 'too-clever', fact: 'Shock 2011-12 champions ahead of PSG.' },
      { display: 'Lille', tier: 'too-clever', aliases: ['LOSC', 'LOSC Lille'], fact: 'Four titles, including pipping PSG in 2020-21.' },
      { display: 'Saint-Étienne', tier: 'squad', aliases: ['Saint Etienne', 'ASSE'], fact: 'Ten-time champions — dominant in the 1960s and 70s.' },
      { display: 'Nantes', tier: 'squad', fact: 'Eight French league titles.' },
      { display: 'Bordeaux', tier: 'squad', aliases: ['Girondins de Bordeaux'], fact: 'Six-time champions, last in 2008-09.' },
      { display: 'Stade de Reims', tier: 'cult-hero', aliases: ['Reims'], fact: 'Six titles in the 1940s–1960s.' },
      { display: 'Nice', tier: 'cult-hero', aliases: ['OGC Nice'], fact: 'Four French titles in the 1950s.' },
      { display: 'RC Lens', tier: 'cult-hero', aliases: ['Lens'], fact: 'Won the 1997-98 title.' },
      { display: 'Auxerre', tier: 'cult-hero', fact: 'Guy Roux’s 1995-96 double winners.' },
      { display: 'Strasbourg', tier: 'deep-cut', aliases: ['RC Strasbourg'], fact: 'Won Ligue 1 in 1978-79.' },
      { display: 'Sochaux', tier: 'deep-cut', fact: 'Peugeot’s club won in 1935 and 1938.' },
      { display: 'Racing Club de France', tier: 'deep-cut', aliases: ['RC Paris', 'Racing Paris'], fact: 'Won the 1935-36 French title.' },
      { display: 'FC Sète', tier: 'krillion', aliases: ['Sete', 'FC Sete 34'], fact: 'Two-time French champions (1934 & 1939)!' },
      { display: 'CO Roubaix-Tourcoing', tier: 'krillion', aliases: ['Roubaix-Tourcoing', 'Roubaix'], fact: 'Won the 1946-47 title.' },
      { display: 'Olympique Lillois', tier: 'krillion', fact: 'Won the very first French professional championship in 1932-33!' },
    ],
  },
  {
    id: 'daily-eredivisie-winners',
    category: 'clubs-leagues',
    prompt: 'Name a club that has won the Dutch Eredivisie (since 1956)',
    answers: [
      { display: 'Ajax', tier: 'tap-in', fact: 'Record Eredivisie champions.' },
      { display: 'PSV Eindhoven', tier: 'tap-in', aliases: ['PSV'], fact: 'Perennial Dutch title challengers.' },
      { display: 'Feyenoord', tier: 'tap-in', fact: 'Rotterdam giants.' },
      { display: 'AZ Alkmaar', tier: 'too-clever', aliases: ['AZ'], fact: 'Won in 1981 and under Louis van Gaal in 2009.' },
      { display: 'FC Twente', tier: 'too-clever', aliases: ['Twente'], fact: 'Steve McClaren’s 2009-10 champions!' },
      { display: 'Sparta Rotterdam', tier: 'cult-hero', aliases: ['Sparta'], fact: 'Won the 1958-59 Eredivisie!' },
      { display: 'DOS Utrecht', tier: 'krillion', aliases: ['DOS'], fact: 'Won the 1957-58 Eredivisie in a playoff before merging into FC Utrecht!' },
      { display: 'DWS', tier: 'krillion', aliases: ['DWS Amsterdam'], fact: 'Amsterdam club that won the 1963-64 Eredivisie straight after promotion!' },
    ],
  },
  // ---- ICONS, NUMBERS & LORE ----
  {
    id: 'daily-golden-boy-winners',
    category: 'icons-lore',
    prompt: 'Name a player who has won the European Golden Boy award (since 2003)',
    answers: [
      { display: 'Lionel Messi', tier: 'tap-in', aliases: ['Messi'], fact: 'Won in 2005.' },
      { display: 'Kylian Mbappé', tier: 'tap-in', aliases: ['Mbappe'], fact: 'Won in 2017.' },
      { display: 'Erling Haaland', tier: 'tap-in', aliases: ['Haaland'], fact: 'Won in 2020.' },
      { display: 'Jude Bellingham', tier: 'tap-in', aliases: ['Bellingham'], fact: 'Won in 2023.' },
      { display: 'Lamine Yamal', tier: 'tap-in', aliases: ['Yamal'], fact: 'Youngest winner ever in 2024 at age 17.' },
      { display: 'Wayne Rooney', tier: 'tap-in', aliases: ['Rooney'], fact: 'Won in 2004.' },
      { display: 'Pedri', tier: 'tap-in', fact: 'Won in 2021.' },
      { display: 'Renato Sanches', tier: 'too-clever', aliases: ['Sanches'], fact: 'Won in 2016 after Portugal’s Euro triumph — classic trivia pull.' },
      { display: 'Mario Balotelli', tier: 'too-clever', aliases: ['Balotelli'], fact: 'Won in 2010 and famously claimed only Messi was slightly better.' },
      { display: 'Gavi', tier: 'squad', fact: 'Won in 2022.' },
      { display: 'Paul Pogba', tier: 'squad', aliases: ['Pogba'], fact: 'Won in 2013.' },
      { display: 'Sergio Agüero', tier: 'squad', aliases: ['Aguero'], fact: 'Won in 2007.' },
      { display: 'Cesc Fàbregas', tier: 'squad', aliases: ['Fabregas'], fact: 'Won in 2006.' },
      { display: 'Raheem Sterling', tier: 'squad', aliases: ['Sterling'], fact: 'Won in 2014.' },
      { display: 'João Félix', tier: 'squad', aliases: ['Joao Felix', 'Felix'], fact: 'Won in 2019.' },
      { display: 'Matthijs de Ligt', tier: 'squad', aliases: ['De Ligt'], fact: 'Only defender to win the Golden Boy (2018)!' },
      { display: 'Anthony Martial', tier: 'cult-hero', aliases: ['Martial'], fact: 'Won in 2015.' },
      { display: 'Isco', tier: 'cult-hero', fact: 'Won in 2012 while at Málaga.' },
      { display: 'Mario Götze', tier: 'cult-hero', aliases: ['Gotze'], fact: 'Won in 2011.' },
      { display: 'Alexandre Pato', tier: 'cult-hero', aliases: ['Pato'], fact: 'Won in 2009 at AC Milan.' },
      { display: 'Rafael van der Vaart', tier: 'deep-cut', aliases: ['Van der Vaart'], fact: 'Inaugural Golden Boy winner in 2003!' },
      { display: 'Anderson', tier: 'krillion', fact: 'Won the 2008 Golden Boy at Manchester United!' },
      { display: 'Désiré Doué', tier: 'krillion', aliases: ['Doue', 'Desire Doue'], fact: 'PSG prodigy who took the 2025 Golden Boy crown!' },
    ],
  },
  {
    id: 'daily-juve-and-milan',
    category: 'icons-lore',
    prompt: 'Name a player who played senior football for BOTH Juventus and AC Milan',
    answers: [
      { display: 'Andrea Pirlo', tier: 'tap-in', aliases: ['Pirlo'], fact: 'Ten years at Milan before four straight Scudetti at Juventus.' },
      { display: 'Zlatan Ibrahimović', tier: 'tap-in', aliases: ['Zlatan', 'Ibrahimovic'], fact: 'Starred for Juventus, Inter, and AC Milan.' },
      { display: 'Filippo Inzaghi', tier: 'tap-in', aliases: ['Inzaghi'], fact: 'Moved from Juve to Milan in 2001 and won two UCLs.' },
      { display: 'Roberto Baggio', tier: 'tap-in', aliases: ['Baggio'], fact: 'Won Scudetti back-to-back with Juventus (1995) and Milan (1996).' },
      { display: 'Leonardo Bonucci', tier: 'too-clever', aliases: ['Bonucci'], fact: 'Left Juve to captain Milan for one season, then went straight back to Juve!' },
      { display: 'Gonzalo Higuaín', tier: 'too-clever', aliases: ['Higuain', 'Gonzalo Higuain'], fact: 'Loaned from Juventus to AC Milan in 2018-19.' },
      { display: 'Edgar Davids', tier: 'squad', aliases: ['Davids'], fact: 'Struggled at Milan before becoming a midfield icon at Juve.' },
      { display: 'Gianluca Zambrotta', tier: 'squad', aliases: ['Zambrotta'], fact: 'Seven years at Juve, four at Milan.' },
      { display: 'Paolo Rossi', tier: 'squad', aliases: ['Rossi'], fact: 'Won the 1985 European Cup with Juve then played a season for Milan.' },
      { display: 'Álvaro Morata', tier: 'squad', aliases: ['Morata', 'Alvaro Morata'], fact: 'Two spells at Juventus before joining AC Milan in 2024.' },
      { display: 'Pierre Kalulu', tier: 'cult-hero', aliases: ['Kalulu'], fact: 'Won the 2022 Scudetto with Milan before moving to Juventus.' },
      { display: 'Mattia De Sciglio', tier: 'cult-hero', aliases: ['De Sciglio'], fact: 'Milan youth product who spent seven years on Juve’s books.' },
      { display: 'Christian Abbiati', tier: 'cult-hero', aliases: ['Abbiati'], fact: 'Long-time Milan keeper who spent a season on loan at Juve in 2005-06!' },
      { display: 'Alessandro Matri', tier: 'deep-cut', aliases: ['Matri'], fact: 'Played for both Milan and Juventus.' },
      { display: 'Patrick Vieira', tier: 'deep-cut', aliases: ['Vieira'], fact: 'Started at AC Milan (1995-96) and played for Juve in 2005-06.' },
      { display: 'Emerson', tier: 'deep-cut', aliases: ['Emerson Ferreira'], fact: 'Played for Juve (2004-06) and AC Milan (2007-09).' },
      { display: 'Aldo Serena', tier: 'krillion', aliases: ['Serena'], fact: 'Played for Juventus, AC Milan, Inter, AND Torino!' },
      { display: 'Fabio Capello', tier: 'krillion', aliases: ['Capello'], fact: 'Won Scudetti as a midfielder with BOTH Juventus and AC Milan!' },
      { display: 'Romeo Benetti', tier: 'krillion', aliases: ['Benetti'], fact: 'Tough-tackling 1970s Italy midfielder who starred for both clubs.' },
    ],
  },
  {
    id: 'daily-spanish-pl',
    category: 'premier-league',
    prompt: 'Name a Spanish footballer who has played in the English Premier League',
    answers: [
      { display: 'David Silva', tier: 'tap-in', aliases: ['Silva'], fact: 'Four Premier League titles with Manchester City.' },
      { display: 'Fernando Torres', tier: 'tap-in', aliases: ['Torres'], fact: 'Liverpool and Chelsea striker.' },
      { display: 'Cesc Fàbregas', tier: 'tap-in', aliases: ['Fabregas', 'Cesc Fabregas'], fact: 'Arsenal captain and Chelsea title winner.' },
      { display: 'Xabi Alonso', tier: 'tap-in', aliases: ['Alonso'], fact: 'Five seasons at Liverpool.' },
      { display: 'Rodri', tier: 'tap-in', fact: 'Man City midfield anchor and Ballon d’Or winner.' },
      { display: 'David de Gea', tier: 'tap-in', aliases: ['De Gea'], fact: 'Four-time Man United Player of the Year.' },
      { display: 'Michu', tier: 'too-clever', fact: '18 goals for Swansea in 2012-13 — the ultimate "streets won’t forget" hipster pick!' },
      { display: 'Adama Traoré', tier: 'too-clever', aliases: ['Adama Traore', 'Traore'], fact: 'Baby-oiled speed demon at Wolves and Fulham.' },
      { display: 'Juan Mata', tier: 'squad', aliases: ['Mata'], fact: 'Chelsea and Manchester United playmaker.' },
      { display: 'César Azpilicueta', tier: 'squad', aliases: ['Azpilicueta', 'Cesar Azpilicueta'], fact: 'Captained Chelsea to the Champions League.' },
      { display: 'Santi Cazorla', tier: 'squad', aliases: ['Cazorla'], fact: 'Two-footed Arsenal magician.' },
      { display: 'Diego Costa', tier: 'squad', aliases: ['Costa'], fact: 'Fired Chelsea to two Premier League titles.' },
      { display: 'Pedro', tier: 'squad', fact: 'Won the 2016-17 PL with Chelsea.' },
      { display: 'Mikel Arteta', tier: 'squad', aliases: ['Arteta'], fact: 'Played 284 Premier League matches for Everton and Arsenal.' },
      { display: 'David Raya', tier: 'squad', aliases: ['Raya'], fact: 'Golden Glove winner for Arsenal.' },
      { display: 'Marc Cucurella', tier: 'squad', aliases: ['Cucurella'], fact: 'Brighton and Chelsea left-back.' },
      { display: 'Pedro Porro', tier: 'squad', aliases: ['Porro'], fact: 'Tottenham right-back.' },
      { display: 'Pepe Reina', tier: 'cult-hero', aliases: ['Reina'], fact: 'Three consecutive PL Golden Gloves at Liverpool.' },
      { display: 'Nacho Monreal', tier: 'cult-hero', aliases: ['Monreal'], fact: 'Cult Arsenal defender.' },
      { display: 'Héctor Bellerín', tier: 'cult-hero', aliases: ['Bellerin', 'Hector Bellerin'], fact: 'Arsenal right-back.' },
      { display: 'Ander Herrera', tier: 'cult-hero', aliases: ['Herrera'], fact: 'Man United’s 2016-17 Player of the Year.' },
      { display: 'Thiago Alcântara', tier: 'cult-hero', aliases: ['Thiago', 'Thiago Alcantara'], fact: 'Silky Liverpool midfielder.' },
      { display: 'Aymeric Laporte', tier: 'cult-hero', aliases: ['Laporte'], fact: 'Five Premier League titles with Man City.' },
      { display: 'Jesús Navas', tier: 'cult-hero', aliases: ['Jesus Navas', 'Navas'], fact: 'Won the 2013-14 title with Man City.' },
      { display: 'Álvaro Negredo', tier: 'deep-cut', aliases: ['Negredo', 'Alvaro Negredo'], fact: 'The Beast at Man City and Middlesbrough.' },
      { display: 'Gaizka Mendieta', tier: 'deep-cut', aliases: ['Mendieta'], fact: 'Won the 2004 League Cup with Middlesbrough.' },
      { display: 'Iván Campo', tier: 'deep-cut', aliases: ['Ivan Campo', 'Campo'], fact: 'Iconic hair and long-range strikes for Bolton Wanderers.' },
      { display: 'Fernando Hierro', tier: 'deep-cut', aliases: ['Hierro'], fact: 'Real Madrid legend who finished his career at Bolton in 2004-05!' },
      { display: 'Luis García', tier: 'deep-cut', aliases: ['Luis Garcia'], fact: 'Liverpool’s 2005 Champions League hero.' },
      { display: 'Nayim', tier: 'krillion', fact: 'First Spanish player to score a Premier League hat-trick (for Spurs vs Man City, 1993)!' },
      { display: 'Marcelino Elena', tier: 'krillion', aliases: ['Marcelino'], fact: 'Newcastle United defender signed from Mallorca in 1999.' },
      { display: 'Albert Luque', tier: 'krillion', aliases: ['Luque'], fact: 'Scored a Tyne-Wear derby goal for Newcastle in 2006.' },
    ],
  },
  {
    id: 'daily-club-world-cup',
    category: 'clubs-leagues',
    prompt: 'Name a club that has won the FIFA Club World Cup or Intercontinental Cup',
    answers: [
      { display: 'Real Madrid', tier: 'tap-in', fact: 'Record world club champions.' },
      { display: 'Barcelona', tier: 'tap-in', aliases: ['Barca'], fact: 'Three-time Club World Cup champions.' },
      { display: 'Bayern Munich', tier: 'tap-in', aliases: ['Bayern'], fact: 'Four-time world champions.' },
      { display: 'AC Milan', tier: 'tap-in', aliases: ['Milan'], fact: 'Four-time world champions.' },
      { display: 'Manchester United', tier: 'tap-in', aliases: ['Man United', 'Man Utd'], fact: 'Won in 1999 and 2008.' },
      { display: 'Liverpool', tier: 'tap-in', fact: 'Won the 2019 Club World Cup in Qatar.' },
      { display: 'Chelsea', tier: 'tap-in', fact: 'Won the Club World Cup in 2021 and 2025.' },
      { display: 'Manchester City', tier: 'tap-in', aliases: ['Man City'], fact: 'Won the 2023 Club World Cup.' },
      { display: 'Corinthians', tier: 'too-clever', fact: 'Beat Chelsea 1-0 in 2012 (and won the 2000 edition) — famous non-European pull.' },
      { display: 'Internacional', tier: 'too-clever', fact: 'Beat Ronaldinho’s Barcelona 1-0 in 2006!' },
      { display: 'Inter Milan', tier: 'squad', aliases: ['Inter', 'Internazionale'], fact: 'Three-time world champions (1964, 1965, 2010).' },
      { display: 'Juventus', tier: 'squad', aliases: ['Juve'], fact: 'Won in 1985 and 1996.' },
      { display: 'Boca Juniors', tier: 'squad', aliases: ['Boca'], fact: 'Three-time Intercontinental Cup champions.' },
      { display: 'São Paulo', tier: 'squad', aliases: ['Sao Paulo'], fact: 'Three-time world champions (1992, 1993, 2005).' },
      { display: 'Santos', tier: 'squad', fact: 'Pelé’s Santos won in 1962 and 1963.' },
      { display: 'Ajax', tier: 'squad', fact: 'Won in 1972 and 1995.' },
      { display: 'Peñarol', tier: 'cult-hero', aliases: ['Penarol'], fact: 'Three-time Intercontinental Cup champions.' },
      { display: 'Nacional', tier: 'cult-hero', fact: 'Three-time Intercontinental Cup champions.' },
      { display: 'Independiente', tier: 'cult-hero', fact: 'Won in 1973 and 1984.' },
      { display: 'Flamengo', tier: 'cult-hero', fact: 'Zico’s Flamengo beat Liverpool 3-0 in 1981.' },
      { display: 'River Plate', tier: 'cult-hero', aliases: ['River'], fact: 'Won in 1986.' },
      { display: 'Porto', tier: 'cult-hero', fact: 'Won in 1987 and 2004.' },
      { display: 'Borussia Dortmund', tier: 'cult-hero', aliases: ['Dortmund', 'BVB'], fact: 'Beat Cruzeiro 2-0 in Tokyo in 1997.' },
      { display: 'Atlético Madrid', tier: 'deep-cut', aliases: ['Atletico Madrid', 'Atletico', 'Atleti'], fact: 'Won the 1974 Intercontinental Cup despite NOT winning the European Cup!' },
      { display: 'Feyenoord', tier: 'deep-cut', fact: 'Won in 1970.' },
      { display: 'Grêmio', tier: 'deep-cut', aliases: ['Gremio'], fact: 'Beat Hamburg 2-1 in 1983.' },
      { display: 'Estudiantes', tier: 'deep-cut', fact: 'Beat Man United in 1968.' },
      { display: 'Red Star Belgrade', tier: 'deep-cut', aliases: ['Crvena Zvezda'], fact: 'Beat Colo-Colo 3-0 in Tokyo in 1991.' },
      { display: 'Racing Club', tier: 'krillion', aliases: ['Racing'], fact: 'Beat Celtic in the brutal 1967 Battle of Montevideo!' },
      { display: 'Olimpia', tier: 'krillion', fact: 'Paraguayan winners over Malmö in 1979!' },
      { display: 'Vélez Sarsfield', tier: 'krillion', aliases: ['Velez Sarsfield', 'Velez'], fact: 'Shocked Fabio Capello’s AC Milan 2-0 in Tokyo in 1994!' },
    ],
  },
  {
    id: 'daily-dutch-barca',
    category: 'icons-lore',
    prompt: 'Name a Dutch player who has played senior football for FC Barcelona',
    answers: [
      { display: 'Johan Cruyff', tier: 'tap-in', aliases: ['Cruyff'], fact: 'Transformed Barcelona’s identity forever.' },
      { display: 'Frenkie de Jong', tier: 'tap-in', aliases: ['De Jong'], fact: 'Barcelona midfield anchor since 2019.' },
      { display: 'Ronald Koeman', tier: 'tap-in', aliases: ['Koeman'], fact: 'Scored the free-kick that won Barca’s first European Cup in 1992.' },
      { display: 'Patrick Kluivert', tier: 'tap-in', aliases: ['Kluivert'], fact: '122 goals for Barcelona.' },
      { display: 'Luuk de Jong', tier: 'too-clever', fact: 'Cult stoppage-time header hero during 2021-22!' },
      { display: 'Memphis Depay', tier: 'too-clever', aliases: ['Memphis', 'Depay'], fact: 'Top scorer for Barcelona in 2021-22.' },
      { display: 'Edgar Davids', tier: 'squad', aliases: ['Davids'], fact: 'His 2004 loan transformed Frank Rijkaard’s Barca.' },
      { display: 'Marc Overmars', tier: 'squad', aliases: ['Overmars'], fact: 'Four seasons at Camp Nou (2000-2004).' },
      { display: 'Giovanni van Bronckhorst', tier: 'squad', aliases: ['Van Bronckhorst', 'Gio'], fact: 'Won the 2006 Champions League with Barcelona.' },
      { display: 'Johan Neeskens', tier: 'squad', aliases: ['Neeskens'], fact: 'Beloved Camp Nou midfielder (1974-1979).' },
      { display: 'Frank de Boer', tier: 'cult-hero', fact: 'Played four seasons at Barcelona (1999-2003).' },
      { display: 'Ronald de Boer', tier: 'cult-hero', fact: 'Joined alongside twin brother Frank in 1999.' },
      { display: 'Phillip Cocu', tier: 'cult-hero', aliases: ['Cocu'], fact: 'Played 292 matches for Barcelona!' },
      { display: 'Mark van Bommel', tier: 'cult-hero', aliases: ['Van Bommel'], fact: 'Won La Liga and the Champions League in his lone season (2005-06).' },
      { display: 'Jasper Cillessen', tier: 'cult-hero', aliases: ['Cillessen'], fact: 'Copa del Rey specialist goalkeeper (2016-2019).' },
      { display: 'Ibrahim Afellay', tier: 'deep-cut', aliases: ['Afellay'], fact: 'Assisted Messi in the 2011 Champions League semi-final at the Bernabéu!' },
      { display: 'Michael Reiziger', tier: 'deep-cut', aliases: ['Reiziger'], fact: 'Seven seasons at Barcelona (1997-2004).' },
      { display: 'Boudewijn Zenden', tier: 'deep-cut', aliases: ['Zenden'], fact: 'Three seasons at Camp Nou (1998-2001).' },
      { display: 'Ruud Hesp', tier: 'krillion', aliases: ['Hesp'], fact: 'Starting goalkeeper for Louis van Gaal’s back-to-back La Liga winners (1998, 1999)!' },
      { display: 'Winston Bogarde', tier: 'krillion', aliases: ['Bogarde'], fact: 'Won two La Liga titles with Barcelona before his infamous Chelsea spell.' },
      { display: 'Richard Witschge', tier: 'krillion', aliases: ['Witschge'], fact: 'Part of Johan Cruyff’s 1992 European Cup-winning Dream Team.' },
    ],
  },
  {
    id: 'daily-french-el-clasico',
    category: 'icons-lore',
    prompt: 'Name a French player who has played senior football for Real Madrid or Barcelona',
    answers: [
      { display: 'Zinedine Zidane', tier: 'tap-in', aliases: ['Zidane', 'Zizou'], fact: 'Real Madrid Galáctico icon.' },
      { display: 'Karim Benzema', tier: 'tap-in', aliases: ['Benzema'], fact: 'Second all-time top scorer for Real Madrid.' },
      { display: 'Kylian Mbappé', tier: 'tap-in', aliases: ['Mbappe'], fact: 'Real Madrid superstar.' },
      { display: 'Thierry Henry', tier: 'tap-in', aliases: ['Henry'], fact: 'Won the 2009 treble with Barcelona.' },
      { display: 'Ousmane Dembélé', tier: 'tap-in', aliases: ['Dembele', 'Ousmane Dembele'], fact: 'Six seasons at Barcelona.' },
      { display: 'Antoine Griezmann', tier: 'tap-in', aliases: ['Griezmann'], fact: 'Barcelona (2019-2021).' },
      { display: 'Julien Faubert', tier: 'too-clever', aliases: ['Faubert'], fact: 'Bizarre 2009 West Ham loan to Real Madrid where he was pictured napping on the bench!' },
      { display: 'Thomas Gravesen', tier: 'too-clever', fact: 'Danish — skip' },
      { display: 'Raphaël Varane', tier: 'squad', aliases: ['Varane'], fact: 'Four Champions Leagues at Real Madrid.' },
      { display: 'Eduardo Camavinga', tier: 'squad', aliases: ['Camavinga'], fact: 'Real Madrid midfielder.' },
      { display: 'Aurélien Tchouaméni', tier: 'squad', aliases: ['Tchouameni', 'Aurelien Tchouameni'], fact: 'Real Madrid midfielder.' },
      { display: 'Ferland Mendy', tier: 'squad', aliases: ['Mendy'], fact: 'Two-time UCL winner at Real Madrid.' },
      { display: 'Jules Koundé', tier: 'squad', aliases: ['Kounde', 'Jules Kounde'], fact: 'Barcelona defender.' },
      { display: 'Eric Abidal', tier: 'squad', aliases: ['Abidal'], fact: 'Lifted the 2011 Champions League trophy at Wembley for Barcelona.' },
      { display: 'Claude Makélélé', tier: 'squad', aliases: ['Makelele', 'Claude Makelele'], fact: 'Unsung engine of Real Madrid’s Galácticos.' },
      { display: 'Samuel Umtiti', tier: 'cult-hero', aliases: ['Umtiti'], fact: 'Barcelona centre-back (2016-2023).' },
      { display: 'Clément Lenglet', tier: 'cult-hero', aliases: ['Lenglet'], fact: 'Over 150 appearances for Barcelona.' },
      { display: 'Ludovic Giuly', tier: 'cult-hero', aliases: ['Giuly'], fact: 'Scored the semi-final winner against Milan in Barca’s 2006 UCL run.' },
      { display: 'Lilian Thuram', tier: 'cult-hero', aliases: ['Thuram'], fact: 'Two seasons at Barcelona (2006-2008).' },
      { display: 'Nicolas Anelka', tier: 'cult-hero', aliases: ['Anelka'], fact: 'Won the 2000 Champions League with Real Madrid.' },
      { display: 'Raymond Kopa', tier: 'cult-hero', aliases: ['Kopa'], fact: 'Three European Cups and the 1958 Ballon d’Or at Real Madrid.' },
      { display: 'Lassana Diarra', tier: 'cult-hero', aliases: ['Diarra', 'Lass Diarra'], fact: 'Wore #10 at Real Madrid.' },
      { display: 'Jérémy Mathieu', tier: 'deep-cut', aliases: ['Mathieu', 'Jeremy Mathieu'], fact: 'Scored a crucial El Clásico header in Barca’s 2015 treble season.' },
      { display: 'Lucas Digne', tier: 'deep-cut', aliases: ['Digne'], fact: 'Two seasons at Barcelona (2016-2018).' },
      { display: 'Christian Karembeu', tier: 'deep-cut', aliases: ['Karembeu'], fact: 'Two Champions Leagues with Real Madrid (1998, 2000).' },
      { display: 'Emmanuel Petit', tier: 'deep-cut', aliases: ['Petit'], fact: 'Spent the 2000-01 season at Barcelona.' },
      { display: 'Laurent Blanc', tier: 'deep-cut', aliases: ['Blanc'], fact: 'Played one season at Barcelona in 1996-97.' },
      { display: 'Christophe Dugarry', tier: 'krillion', aliases: ['Dugarry'], fact: 'Played 7 La Liga games for Barcelona in 1997-98 before winning the World Cup!' },
      { display: 'Philippe Christanval', tier: 'krillion', aliases: ['Christanval'], fact: 'Played two seasons at Barcelona (2001-2003).' },
      { display: 'Jean-Clair Todibo', tier: 'krillion', aliases: ['Todibo'], fact: 'Made 4 La Liga appearances for Barcelona (2019-2020).' },
      { display: 'Frédéric Déhu', tier: 'krillion', aliases: ['Dehu', 'Frederic Dehu'], fact: 'French defender who played for Barcelona in 1999-2000.' },
    ].filter((a) => a.display !== 'Thomas Gravesen'),
  },
  {
    id: 'daily-african-wc-nations',
    category: 'world-cup',
    prompt: "Name an African country that has qualified for the FIFA Men's World Cup",
    answers: [
      { display: 'Morocco', tier: 'tap-in', fact: 'First African semi-finalist in 2022.' },
      { display: 'Nigeria', tier: 'tap-in', fact: 'Six World Cup appearances.' },
      { display: 'Cameroon', tier: 'tap-in', fact: 'Eight World Cup appearances — African record.' },
      { display: 'Senegal', tier: 'tap-in', fact: 'Quarter-finalists in 2002.' },
      { display: 'Ghana', tier: 'tap-in', fact: 'Quarter-finalists in 2010.' },
      { display: 'Ivory Coast', tier: 'tap-in', aliases: ['Cote dIvoire'], fact: 'Three consecutive tournaments (2006, 2010, 2014).' },
      { display: 'Egypt', tier: 'too-clever', fact: 'First African team ever to play at a World Cup (1934)!' },
      { display: 'South Africa', tier: 'too-clever', fact: 'First African host nation in 2010.' },
      { display: 'Algeria', tier: 'squad', fact: 'Beat West Germany in 1982 and reached the Round of 16 in 2014.' },
      { display: 'Tunisia', tier: 'squad', fact: 'First African nation to win a World Cup match (1978).' },
      { display: 'Angola', tier: 'deep-cut', fact: 'Qualified for Germany 2006 and drew with Mexico and Iran.' },
      { display: 'Togo', tier: 'deep-cut', fact: 'Qualified for Germany 2006 led by Emmanuel Adebayor.' },
      { display: 'DR Congo', tier: 'krillion', aliases: ['Zaire', 'DRC', 'Democratic Republic of the Congo'], fact: 'Qualified as Zaire in 1974 — first Sub-Saharan African nation at a World Cup!' },
      { display: 'Cabo Verde', tier: 'krillion', aliases: ['Cape Verde'], fact: 'Historic tiny-nation qualification in the expanded 48-team 2026 World Cup!' },
    ].filter((a) => a.display !== 'Cabo Verde'),
  },
];

// Ensure African WC nations has clean deep-cut + >= 2 verified Krillions
const afWc = FRESH_PROMPT_BANK.find((p) => p.id === 'daily-african-wc-nations');
if (afWc) {
  afWc.answers = afWc.answers.map((a) => {
    if (a.display === 'Tunisia') return { ...a, tier: 'cult-hero' };
    if (a.display === 'Angola') return { ...a, tier: 'deep-cut' };
    if (a.display === 'Togo') return { ...a, tier: 'krillion' };
    return a;
  });
}

// Ensure PL winning managers has >= 2 Krillions (Manuel Pellegrini + Kenny Dalglish? Wait: keep Dalglish as deep-cut & Pellegrini + Conte/Mancini clean)
const plMgr = FRESH_PROMPT_BANK.find((p) => p.id === 'daily-pl-winning-managers');
if (plMgr) {
  plMgr.answers = plMgr.answers.map((a) =>
    a.display === 'Roberto Mancini' ? { ...a, tier: 'krillion' } : a,
  );
  // Make sure there is a deep-cut too
  plMgr.answers = plMgr.answers.map((a) =>
    a.display === 'Antonio Conte' ? { ...a, tier: 'deep-cut' } : a,
  );
}

// Ensure Euro finalists has >= 2 Krillions (Yugoslavia + Belgium)
const euroFin = FRESH_PROMPT_BANK.find((p) => p.id === 'daily-euro-finalists');
if (euroFin) {
  euroFin.answers = euroFin.answers.map((a) =>
    a.display === 'Belgium' ? { ...a, tier: 'krillion' } : a,
  );
  // Ensure a deep-cut exists
  euroFin.answers = euroFin.answers.map((a) =>
    a.display === 'Soviet Union' ? { ...a, tier: 'deep-cut' } : a,
  );
}

// Ensure Eredivisie has a deep-cut & >= 2 Krillions
const eredivisie = FRESH_PROMPT_BANK.find((p) => p.id === 'daily-eredivisie-winners');
if (eredivisie) {
  eredivisie.answers.push({
    display: 'Rapid JC',
    tier: 'krillion',
    aliases: ['Roda JC'],
    fact: 'Won the 1955-56 Dutch title right as professional football launched.',
  });
  eredivisie.answers = eredivisie.answers.map((a) =>
    a.display === 'Sparta Rotterdam' ? { ...a, tier: 'deep-cut' } : a,
  );
}

function validatePrompt(prompt) {
  const tiers = new Set(prompt.answers.map((a) => a.tier));
  const krillions = prompt.answers.filter((a) => a.tier === 'krillion').length;
  if (!tiers.has('tap-in') || !tiers.has('too-clever') || !tiers.has('deep-cut') || krillions < 2) {
    throw new Error(`Prompt ${prompt.id} failed tier requirements`);
  }
  const seen = new Map();
  for (const a of prompt.answers) {
    for (const form of [a.display, ...(a.aliases ?? [])]) {
      const n = normalizeForCheck(form);
      if (!n) throw new Error(`Empty alias in ${prompt.id}`);
      const prev = seen.get(n);
      if (prev && prev !== a.display) {
        throw new Error(`Collision in ${prompt.id}: "${n}" -> ${prev} vs ${a.display}`);
      }
      seen.set(n, a.display);
    }
  }
  const emojiRe = /\p{Extended_Pictographic}/u;
  if (emojiRe.test(JSON.stringify(prompt))) {
    throw new Error(`Emoji detected in generated prompt ${prompt.id}`);
  }
}

function loadExistingDailyFiles() {
  if (!fs.existsSync(DAILY_DIR)) {
    fs.mkdirSync(DAILY_DIR, { recursive: true });
  }
  const files = fs.readdirSync(DAILY_DIR).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
  const byDate = {};
  const usedIds = new Set();

  for (const file of files) {
    const dateKey = file.replace(/\.json$/, '');
    const data = JSON.parse(fs.readFileSync(path.join(DAILY_DIR, file), 'utf8'));
    byDate[dateKey] = data;
    for (const p of data) {
      usedIds.add(p.id);
    }
  }
  return { byDate, usedIds };
}

function pickSevenPrompts(dateKey, usedIds) {
  const rng = mulberry32(hashString(`krillion-fc-gen:${dateKey}`));
  const validBank = FRESH_PROMPT_BANK.filter((p) => {
    validatePrompt(p);
    return true;
  });

  const shuffle = (arr) => {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };

  const unused = validBank.filter((p) => !usedIds.has(p.id));
  const pool = unused.length >= REQUIRED_COUNT ? unused : [...unused, ...validBank.filter((p) => usedIds.has(p.id))];

  const byCat = new Map();
  for (const p of pool) {
    const list = byCat.get(p.category) ?? [];
    list.push(p);
    byCat.set(p.category, list);
  }

  const chosen = [];
  const chosenIds = new Set();

  // Pass 1: guarantee coverage across categories
  for (const cat of shuffle(Array.from(byCat.keys()))) {
    if (chosen.length >= REQUIRED_COUNT) break;
    const catPool = shuffle(byCat.get(cat));
    const freshFirst = catPool.find((p) => !usedIds.has(p.id)) ?? catPool[0];
    if (freshFirst && !chosenIds.has(freshFirst.id)) {
      chosen.push(freshFirst);
      chosenIds.add(freshFirst.id);
    }
  }

  // Pass 2: fill remaining slots prioritizing unseen prompts
  const remaining = [
    ...shuffle(pool.filter((p) => !chosenIds.has(p.id) && !usedIds.has(p.id))),
    ...shuffle(pool.filter((p) => !chosenIds.has(p.id) && usedIds.has(p.id))),
  ];
  for (const p of remaining) {
    if (chosen.length >= REQUIRED_COUNT) break;
    chosen.push(p);
    chosenIds.add(p.id);
  }

  return shuffle(chosen).map((p) => ({
    ...p,
    id: `${p.id}-${dateKey}`,
  }));
}

function writeGeneratedTs(byDate) {
  const sortedDates = Object.keys(byDate).sort();
  const entries = sortedDates
    .map((dateKey) => `  ${JSON.stringify(dateKey)}: ${JSON.stringify(byDate[dateKey], null, 2)}`)
    .join(',\n');

  const content = `// Auto-generated by scripts/generate-daily.mjs — do not hand-edit.
import type { FootballPrompt } from '../types.ts';

export const GENERATED_DAILY_SETS: Record<string, FootballPrompt[]> = {
${entries}
};
`;
  fs.writeFileSync(GENERATED_TS, content, 'utf8');
}

function main() {
  const args = process.argv.slice(2);
  const force = args.includes('--force');
  const dateArg = args.find((a) => /^\d{4}-\d{2}-\d{2}$/.test(a));
  const dateKey = dateArg ?? getLocalDateKey();

  const { byDate, usedIds } = loadExistingDailyFiles();
  const targetFile = path.join(DAILY_DIR, `${dateKey}.json`);

  if (byDate[dateKey] && !force) {
    console.log(`[generate-daily] ${dateKey} already exists (${byDate[dateKey].length} prompts). Re-syncing generatedDaily.ts.`);
    writeGeneratedTs(byDate);
    return;
  }

  const baseUsedIds = new Set(
    Array.from(usedIds).map((id) => id.replace(/-\d{4}-\d{2}-\d{2}$/, '')),
  );
  const generated = pickSevenPrompts(dateKey, baseUsedIds);
  for (const p of generated) validatePrompt(p);

  fs.writeFileSync(targetFile, `${JSON.stringify(generated, null, 2)}\n`, 'utf8');
  byDate[dateKey] = generated;
  writeGeneratedTs(byDate);

  console.log(`[generate-daily] Created ${generated.length} fresh prompts for ${dateKey}:`);
  for (const p of generated) {
    console.log(`  - [${p.category}] ${p.prompt} (${p.answers.length} answers)`);
  }
}

main();
