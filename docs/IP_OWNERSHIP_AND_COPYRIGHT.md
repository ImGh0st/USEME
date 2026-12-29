# USEME intellectual-property and copyright register

**Status:** Pre-launch checklist. This file is not an ownership assignment or legal opinion.

## 1. Distinguish the rights

- **Copyright** can protect original source code, interface text, graphics, illustrations, photographs, videos and documentation. It does not by itself clear the brand name for use.
- **Trademark** protects a distinctive source identifier such as USEME, its logo and relevant service marks in the appropriate classes. Do not assume that an available domain or company name means the trademark is available.
- **Third-party rights** can exist in customer/worker uploads, product logos, music, maps, photos, fonts, code, datasets and partner listings even if the app itself was authored independently.

## 2. Source and asset provenance

The current application source is a private, dependency-light prototype. `package.json` declares no third-party runtime npm dependencies; the backend uses Node.js built-ins. This is not a full software bill of materials and does not clear every pre-existing source file, icon, font, image, name or future dependency.

Before production:

1. Record the legal IP owner (individual or registered entity) and the date on which the project rights are held by that owner.
2. Obtain signed IP assignment/confidentiality agreements from every employee, contractor, designer, developer and agency whose work is included. Keep source files, invoices, statements of work and assignment records.
3. Review and record the provenance and licence terms for every logo, icon, illustration, font, image, template, code snippet, dataset and AI-generated asset. Remove anything with unclear provenance.
4. Keep a dependency SBOM and licence scan for each release. Track notices and obligations for permissive, copyleft and commercial licences. Re-run on every new dependency.
5. Do not copy competitor code, layouts, brand assets, provider photos, map tiles, reviews, logos or marketing content without documented permission or a lawful basis.
6. Require uploaders to confirm they own or have permission to share media. Provide an accessible rights-reporting channel and a human review record. Do not automatically delete content based only on an unverified allegation.

## 3. USEME brand clearance

The word `USEME` and logo have **not** been legally cleared by this build. Before public marketing, perform a professional exact/phonetic/similar-mark search in the official Indian Trade Marks Registry, check company/domain/social handles, assess conflicts in the intended service classes, and obtain an attorney's written clearance recommendation. Keep the search report and filing receipts.

Official resources:

- IP India trademark basics: https://ipindia.gov.in/page-content/basics-of-trademarks
- IP India trademark filing process: https://www.ipindia.gov.in/application-workflow/trademark-filing-process
- IP India official fee schedule: https://www.ipindia.gov.in/pages/trade-marks/learn/forms-and-official-fees
- Copyright Act, 1957: https://www.indiacode.nic.in/indiacode/handle/123456789/1367?view_type=browse

The trademark classes, applicant, ownership basis and filing wording must be selected by the owner with an Indian trademark professional; this file does not claim that USEME is available or registered.

## 4. Copyright complaint operations

The prototype provides:

- Public report intake for copyright, trademark and other IP concerns.
- Required rights-holder/agent, good-faith and accuracy declarations.
- Encrypted claimant contact details, reported URLs and evidence text at rest.
- A reference code and privacy-limited status lookup.
- Administrator-only review and reasoned action records, with audit events.
- A rate limit suitable only for a single-process pilot; production must move limits to a shared Redis/API gateway.

The report intake does not determine infringement, automatically remove content, send legal notices, verify claimant identity or deliver notices to the uploader. A formal notice/counter-notice and restoration process needs legal review, authenticated content-owner mapping, monitored contact channels, evidence retention and trained operators before it is advertised as a statutory process.

## 5. Public legal notices

`terms.html`, `privacy.html`, `copyright.html`, `community.html` and `safety.html` are product-policy drafts. Production startup requires the operating entity/contact details and `LEGAL_REVIEW_APPROVED=true`; the flag must only be set after actual counsel approval. The entity and contact placeholders are injected from environment variables at runtime.

## 6. Release ownership sign-off

- [ ] IP owner and entity confirmed
- [ ] Founder/contractor/agency assignments signed
- [ ] Brand name and logo cleared by Indian trademark counsel
- [ ] Logo, fonts, iconography, photos and marketing assets provenance recorded
- [ ] Dependency SBOM and licence review archived
- [ ] User upload licence and moderation policy legally approved
- [ ] Copyright/grievance contact is staffed and monitored
- [ ] Public notice and response procedure is operationally tested
