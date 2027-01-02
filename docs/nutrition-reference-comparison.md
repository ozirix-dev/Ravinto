# Reseptit-lähteiden paikallinen vertailu

Ravinto tukee Reseptien ravintolähteiden, versioiden ja mittatietojen
tarkistusta. Työkalu ei muuta Reseptien reseptejä, laskentaa, lähdetietueita,
käännöksiä tai julkaisuja. Se tuottaa vain paikallisen katselmointipaketin.

## Rajaus ja hyväksymisportti

- Syötteet annetaan aina nimettyinä tiedostopoluina. Työkalu ei tee verkkohautua,
  hae toisten repojen työhakemistoja eikä käynnistä ulkopuolista koodia.
- Sama Fineli-tunniste eri päiväversona tai julkaisuna säilyy erillisenä.
  Vastaavuus ei tarkoita julkaisu- tai laskentahyväksyntää.
- Puuttuva, `null`, nolla, jälki, raja-arvo, tuntematon ja ristiriita eivät
  muuntu toisikseen.
- Raportti ei tee automaattista korvauspyyntöä. Reseptien kuluttajakenttien
  muutos vaatii Reseptien omat hyväksymisportit.
- Virallinen R1-sopimus tarkistaa myös liitteen Git blob -tunnisteet,
  koontiluvut ja jokaisen 203 nimikkeen prioriteettirivin.

## Toteutus

Vertailu käyttää Node.js:n vakiokirjastoa eikä tarvitse uusia riippuvuuksia.
Lähdevertailun käyttö rajataan seuraaviin syötemuotoihin:

1. `glycemic-load-pilot-input.json`
2. `food-records.json`
3. `fineli-release-20-reference.json`

`--priorities`-tiedosto ei ole vapaaehtoinen R1:n varmennusajossa. R1 lukitsee
Reseptit-repon, revision, jokaisen GitHub-blob-polun, tiedostotarkisteen,
prioriteettiliitteen tavut ja molemmat `--case`-tiedostot. Ilman tämän
sidoksen raportin tila jää `PARTIAL`, eikä se väitä lähderevision
varmistamista. Laskentamuistiot käsitellään vain kyseisen reseptin rajattuna
näyttönä.

Paikallinen ajo:

```sh
npm run nutrition:compare -- \
  --pilot <glycemic-load-pilot-input.json> \
  --history <food-records.json> \
  --reference <fineli-release-20-reference.json> \
  --priorities <ravinto-priorities.json> \
  --case <kaurakeksit-calculation.json> \
  --case <keto-joulutortut-calculation.json> \
  --output tmp/nutrition/reference-check
```

Raportti tarkistetaan samoilla syötteillä:

```sh
npm run nutrition:validate -- \
  --pilot <glycemic-load-pilot-input.json> \
  --history <food-records.json> \
  --reference <fineli-release-20-reference.json> \
  --priorities <ravinto-priorities.json> \
  --case <kaurakeksit-calculation.json> \
  --case <keto-joulutortut-calculation.json> \
  --output tmp/nutrition/reference-check
```

Tuotantovalitsin hyväksyy vain Ravinnon repon
`tmp/nutrition/`-hakemiston alaiset polut. Koko polku tarkistetaan ennen
kirjoitusta: Windowsin kirjainkokoalias, symlink/junction, hardlink-identiteetti,
syötetiedosto ja jo olemassa oleva tulostiedosto. Kaikki kolme tulosta
kirjoitetaan staging-hakemistoon ja vain vaarattoman etukäteistarkistuksen
jälkeen nykyinen paketti vaihdetaan palautettavasti.

`tmp/` on Gitin ja Jekyll-julkaisun ulkopuolella. Ajossa syntyy täsmälleen
kolme tiedostoa:

- `manifest.json`: syötteiden tavut ja tiivisteet, lähtökoonti, tulostiedostojen
  tiivisteet, lähderepo, revisio, polku, case-sidonta, pakolliset portit sekä
  kuluttajaan tehtyjen kirjoitusten määrä;
- `changes.jsonl`: version, mitta-, tila- ja puuttuvan tiedon havainnot;
- `summary.md`: ihmisen luettava katselmointiyhteenveto.

Manifestissa ei ole ajoaikaa, joten samat tavut tuottavat saman
analyysitarkisteen. Sekä vertailu että validointi pysähtyvät puuttuvaan lähteeseen,
rikkinäiseen JSON:iin, tarkisteen rikkomiseen tai tarkistamattomaan historialliseen
duplikaattiin.

Jokaisessa tietuevertailussa säilytetään nykyinen ja ehdokas,
per100g-arvot sekä niiden tila (`MISSING_FIELD`, `MISSING_MEASUREMENT`,
`COMPONENT_NOT_REPORTED`, `REPORTED_ZERO`, `REPORTED_NUMERIC`, `TRACE`,
`CENSORED`, `UNKNOWN`, `CONFLICT`), yksikkö, basis, tuotteentila,
hiilihydraattimääritelmä, komponenttiprovenienssi ja tietuerakenteen SHA-256.
Sama Fineli-tunniste ei osoita samaa tilaa eri versioissa.

## R1:n lukittavat havainnot

Ensimmäinen vertailu tarkistaa:

- kananmunan 858 kolme viiteversiota sekä munakokkelin 4 × 55 g = 220 g
  mittanäytön;
- keltasipulin 335 erilliset pieni-, keski- ja suurikoon mitat;
- voin 500, kuohukerman 631 ja riisin 11521 eri ruokalusikkamassat;
- riisin RAW-tilan eston, jos tulkittava tila olisi kypsä tai tuntematon;
- valkosipulin 393 ja mustapippurin 11177 puuttuvat kuidut/polyolit;
- kaurahiutaleiden 153 ja leivinjauheen 74 puuttuvat polyolit sekä
  kaurakeksien lähdekeskeisen HOLD-tilan;
- sitruunamehun 11557 täsmällisen historiallisen duplikaattijärjestyksen;
- keto-joulutorttujen 34764-tietueen rajauksen historiallisen rekisterin
  ulkopuoliseen laskentatodisteeseen.

Kaikki korvauslippujen arvot pysyvät `false`-tilassa, ja
`writes_to_consumer` on aina nolla. Yksikkö-, tila- tai mittaepävarmuus on
katselmointitarve, ei lupaa täydentää lukua.

Ennen tuotantobuildia työkalupolusta ajetaan:

```sh
npm run prepare:nutrition-site-probe
```

Buildin jälkeen `npm run check:nutrition-site` varmistaa, ettei
publication-probe-merkki eikä `tmp/nutrition/`, `scripts/nutrition/` tai
`tests/nutrition/` ole `_site`-puussa, hakutiedossa tai sivustokartassa.

## Lähdemaininta

Fineli: Terveyden ja hyvinvoinnin laitos, CC BY 4.0. R1:n Fineli-tiedot ovat
Reseptien tarkkaan revisioon sidottua vertailetietoa. Ravinnon muutoksia ovat
rajauksen, ryhmittelyn, tarkisteiden ja puuttuvuuksien raportointi. THL ei ole
hyväksynyt Ravinnon raporttia tai antanut sille toimittajastatusta.
