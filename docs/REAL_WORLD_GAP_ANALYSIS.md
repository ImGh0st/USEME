# USEME — Real-world risks, solutions and launch priorities

**Research snapshot:** 23 December 2026  
**Initial launch assumption:** one Indian city, one or two tightly controlled service verticals, with expansion only after operating metrics and legal readiness are proven.

This is an implementation-oriented product risk register, not legal advice or a claim that every control below has been built. The research mixes official government material, an ILO qualitative study, a reported nationwide gig-worker survey and individual customer anecdotes. Each evidence type has different limits; anecdotal stories are signals for product discovery, not prevalence estimates.

## 1. What real users are experiencing

### Customer-side pain points

1. **The advertised price is not the final price.** A customer may see a low starting price, then receive a substantially higher quote after the worker arrives. A Delhi Reddit discussion about a drain-cleaning visit illustrates the confusion between a booking/inspection fee and a repair quote; it is anecdotal, not representative. [Discussion](https://www.reddit.com/r/NewDelhi/comments/1txyyb9/booked_a_309_drain_cleaning_service_on_urban/).
2. **Trust claims can be ambiguous.** A reported house-help marketplace article describes missed replacements, workers whose practical ability allegedly did not match their profile, refund friction and customers being unclear about background verification. The article also includes the company's response that these were exceptions. [Mint report](https://www.livemint.com/companies/start-ups/uber-housekeeping-services-housekeeper-apps-startups-broomees-snabbit-pronto-urban-company-insta-help-bookmybai-meehelp-11752138582826.html).
3. **Repair evidence is difficult to preserve.** Customers can struggle to prove what was broken before work, what the technician found, which parts were replaced, whether they approved the extra cost, and whether the final result matches the quote. A Hyderabad Reddit thread contains anecdotal questions about service rates and parts transparency. [Discussion](https://www.reddit.com/r/hyderabad/comments/1mpv4zd/has_anyone_got_an_service_from_urban_company_app/).
4. **Refund and support failures are a systemic risk for digital marketplaces.** Government data recorded 511,196 e-commerce grievances at the National Consumer Helpline during 2025 (the figure covers e-commerce broadly, not only home services). The official list includes recurring complaints around non-delivery, damaged/wrong goods, refunds/replacements and deficient service/support. [Ministry of Consumer Affairs release](https://www.pib.gov.in/PressReleaseIframePage.aspx?PRID=2308759&lang=2&reg=48) and [Lok Sabha answer](https://sansad.in/getFile/lsapps/loksabhaquestions/annex/188/AU4041_1jbDze.pdf).

### Worker-side pain points

The ILO's 2026 India study groups platform-worker grievances into four broad areas: earnings security; algorithmic/platform management; physical and psychological well-being; and basic amenities/social security. Reported examples include opaque commissions, deductions and work allocation, cancellations after workers have travelled, ratings affecting access to work, deactivation without clear reasons, harassment, accidents and weather exposure. This was qualitative research and should not be read as a statistical estimate of all Indian platform workers. [ILO report](https://www.ilo.org/sites/default/files/2026-10/ILO_GH-LDRM-Report_WEB_2.pdf).

A separate 2026 nationwide survey of 1,000 platform workers reported that 62.2% lacked health insurance, 44.2% lacked accident insurance, 59.3% received no platform safety training/resources, and many respondents reported road/heat-related risks. These figures describe the surveyed group, not every worker in India. [Business Standard report](https://www.business-standard.com/economy/news/platform-workers-face-high-occupational-risks-limited-protection-survey-126090301509_1.html).

## 2. Product principles USEME should enforce

- **No surprise charges:** a customer sees inspection/call-out charges separately from repair estimates. Every quote discloses scope, labour, parts, taxes, platform fees, exclusions, validity and likely variance. Extra work requires a new itemised quote and explicit approval.
- **No hidden worker deductions:** before accepting a job, workers see the gross quote, platform fee, payment fees/taxes where relevant, expected net amount, travel assumption, cancellation terms and payout date.
- **Evidence before opinion:** keep a timestamped evidence trail for initial condition, inspection, quote, changes, parts, work completion and sign-off. AI observations must not be presented as a confirmed diagnosis.
- **Verification is granular:** identity, experience, skill assessment, certificate and statutory licence are separate claims with issuer, verification method, expiry and scope.
- **Fair process:** users get clear reasons, a human appeal path and access to the evidence used in significant account, payment or ranking decisions. Do not permanently deactivate on a single unreviewed complaint or unexplained score.
- **Consent is specific and reversible:** location, photos/videos, document verification, AI processing, marketing and public profile visibility each have distinct purposes and controls.
- **Safety over conversion:** workers may refuse unsafe/unlawful work without an automatic rating or ranking penalty. Customers can report misconduct and access emergency support.
- **One city done well beats a global mock launch:** launch only services where supply, support, refunds, insurance, licensing and operational response can be delivered reliably.

## 3. Prioritised gap register

| Priority | Failure mode to prevent | USEME implementation requirement | Success metric |
|---|---|---|---|
| P0 | Surprise repair price | Itemised inspection fee + labour + parts + taxes/fees + exclusions; quote acceptance; revised estimate approval; immutable quote version history | Complaints about price changes; extra-work disputes |
| P0 | Customer pays but work is incomplete | Milestone evidence, completion confirmation, dispute hold with licensed payment provider, explicit refund rules and reconciliation | Refund time; payment disputes; completion-to-payment mismatch |
| P0 | Worker travels and customer cancels/no-shows | Arrival/travel status, customer contact attempts, clear cancellation windows, fair travel/cancellation compensation rule, emergency cancellation reason | Cancel-after-travel rate; worker unreimbursed travel |
| P0 | Worker no-show / vanishes | Slot reconfirmation, grace period, escalation, customer-approved reassignment and refund if replacement unavailable | Provider no-show rate; replacement time |
| P0 | Unsafe customer premises or unsafe job | Worker refusal reason, incident reporting, check-in timer, SOS, trusted contact, masked calling, human safety escalation, no penalty for bona fide safety refusal | Safety incidents; resolution time; repeat unsafe accounts |
| P0 | Fake profile or false competence | Identity proof separated from skill assessment and regulated licence; practical demonstration; expiry/issuer audit; visible claim labels | Verification reversals; skill mismatch; rework |
| P0 | Fake reviews / retaliation | Verified-booking review rules; structured categories; moderation evidence; right of reply; appeal; detect coordinated/fraud patterns without auto-punishment | Review disputes; suspicious review rate |
| P0 | Worker earnings unclear | Pre-acceptance net-pay calculator; itemised commission/fees; payout ledger; cancellation pay; downloadable statement | Net earnings per active hour after declared expenses; payout SLA |
| P0 | Complaint trapped in chatbot | Named grievance officer, ticket ID, severity/SLA, human escalation, customer and worker channels, status history, reasoned outcome, appeal and audit export | First response; median resolution; reopen rate |
| P0 | Personal files exposed or abused | Private quarantine storage, scanning, content validation, resource-based ACL, time-limited signed downloads, retention/deletion, user revocation | Unauthorized file access; scan latency; deletion SLA |
| P0 | Location misuse | Just-in-time consent for active job only; no off-duty tracking; coarse discovery location; recipient and time limits; access log; emergency stop | Unauthorized location access; consent revocation rate |
| P0 | Account takeover/payment fraud | MFA for sensitive actions, device/session controls, login/payment risk checks, webhook signing, idempotency, reconciliation and human fraud review | Fraud loss; account takeover; duplicate capture |
| P0 | Unfair automated suspension | Explainable notice, evidence shown to affected user, human reviewer, appeal timeline, temporary restriction proportional to risk | Appeals upheld; wrongful suspension rate |
| P1 | Unreliable repeat service | Service-level commitments, replacement flow, warranty terms, rework path, provider quality coaching | Repeat booking rate; rework/warranty claims |
| P1 | Spare parts authenticity/price dispute | Part Passport: brand/model/part number, supplier, invoice, customer approval, returned old part, warranty | Missing invoice rate; parts disputes |
| P1 | Service coverage gap | Live/accurate service areas, provider availability calendar, queue/capacity, demand forecast | Search-to-available-provider rate |
| P1 | Small businesses cannot manage teams | Company verification, roles, shift/roster, staff assignment, contracts, purchase approvals, invoice and GST report exports | Active business accounts; repeat contracts |
| P1 | Customers with limited digital literacy | Voice notes, Telugu/Hindi/English, low-bandwidth flows, assisted booking, clear phone support | Completion rate by language/device/connectivity |
| P1 | Lost booking updates | In-app notifications, SMS/WhatsApp consented fallback, delivery receipts, offline queue and retry/idempotency | Missed notification rate |
| P1 | Worker stops working due to illness or severe weather | Emergency pause, safe-work warnings, no automatic late penalty for declared disruption; support and social-security information | Weather-related penalties; incident closure |
| P2 | Secondary marketplace conflicts | Distinct data models, moderation, consent, regulated workflow and dedicated business policies for matrimony, jobs, property, healthcare etc. | Marketplace-specific safety/compliance metrics |

## 4. The requested photo and small-video problem examination feature

### Current development implementation

The booking flow now accepts up to five photos (8 MB each) and one MP4/QuickTime video (20 MB, duration validated at 1–45 seconds). The backend:

- Sniffs JPEG/PNG/WebP/MP4/QuickTime signatures rather than trusting a browser-supplied MIME type.
- Generates opaque storage keys and keeps files outside the public web root.
- Applies file and per-booking count limits, calculates SHA-256 hashes, and stores attachment metadata.
- Requires explicit customer opt-in before eligible category-matched providers can see media while quoting.
- Keeps unshared evidence private until the chosen provider is assigned; unrelated accounts receive a not-found response.
- Uses image canvas re-encoding in the web client to scale images and strip common image metadata before upload.
- Shows photo previews and playable video evidence in customer activity and worker opportunities, with authenticated byte-range video delivery.
- Lets workers quote a minimum/maximum on-site time range instead of presenting a falsely precise single duration; the customer sees that range with the worker quote.

A booking can have a short evidence note (maximum 240 characters) to describe what the provider should examine.

### Important limits

The development adapter marks every upload `BASIC_VALIDATED_UNSCANNED`. It does **not** run antivirus, sandboxing, server-side video inspection/transcoding, video metadata stripping, or AI visual analysis. The basic MP4 header duration check is not a substitute for full media decoding, codec validation or malware scanning. Do not use this development uploader for identity documents or treat it as production-safe until the scanning and media pipeline is implemented.

### Production-grade Evidence Timeline

Implement evidence as a versioned case timeline, not just a file attachment:

1. **Customer pre-inspection:** symptom description, photos/video, asset/vehicle make/model/year, approximate age, recent repair, when the issue began and whether it is intermittent.
2. **Safety screen:** burning smell, smoke, exposed wiring, gas smell, water near electricity, vehicle braking/steering failure, structural instability, injury or other immediate-danger prompts. Show appropriate emergency guidance and block ordinary dispatch for clearly unsafe scenarios pending human/operator review.
3. **AI pre-triage (optional, consented):** return likely service category, visible observations, missing information/questions and urgency flags—not a definitive diagnosis, repair guarantee or price. Display uncertainty and reasons. Never instruct an unqualified customer to open electrical appliances, handle live wiring, work with fuel/gas, or perform risky repair steps.
4. **Worker inspection:** before-work photos, inspection checklist, observed fault, measurements where appropriate and worker explanation.
5. **Quotation:** structured line items, parts/labour/tax/fees, scope, exclusions, expected time, warranty and validity.
6. **Change request:** new finding + evidence + revised itemised cost; customer accepts/rejects before the work proceeds.
7. **Parts record:** part brand, part number, supplier invoice, price, customer approval, warranty and old part disposition.
8. **Completion evidence:** after-work images, test/quality checklist, invoice, customer acceptance and warranty record.
9. **Dispute evidence:** preserve timeline and signed event history while offering access/export to each authorized party; apply a defined retention schedule and legal hold where required.

### AI analysis contract

Every analysis should store provider/model/version, prompt/template version, consent record, input attachment IDs and hashes, timestamp, output schema, confidence calibration/uncertainty, safety flags, human corrections and final professional diagnosis separately. Never train on customer uploads without a separate lawful basis and clear opt-in. Make AI processing optional; the service request must still work without it. Do not infer sensitive traits or identify people in photos.

## 4A. Private calling and contact privacy

The account payload previously exposed the phone field from the general user serializer. This is now removed from registration, login and `/me` responses and covered by a regression test. A raw mobile number is not a public marketplace attribute.

The first Private Connect implementation adds phone-ownership verification against a configurable OTP adapter, booking-authorized masked-call requests, expiring sessions, reverse-direction duplicate-call prevention, signed provider callbacks, provider event IDs and state-order validation. The API never returns participant numbers, and call session/audit rows do not contain the numbers.

**Not yet live:** a real carrier/telephony adapter and number inventory have not been connected. UI masking alone cannot hide caller ID at the telecom layer. The selected provider must confirm Indian number availability, commercial/KYC approval, two-way caller-ID hiding, coverage and pricing, expiry enforcement, data-processing terms and complaint support. When unavailable, USEME must fail closed and direct users to booking updates or platform support; the current development slice does not yet include secure messaging. It must never reveal the original number as a fallback. Do not record call audio by default. Recording/transcription needs separate consent and legal review.

The integration contract is documented in `docs/TELEPHONY_ADAPTER.md`. Exotel documents a virtual-number/number-masking approach and notes India number provisioning is subject to KYC/availability; this is a vendor candidate, not a confirmed selection or integration. [Exotel virtual-number setup documentation](https://developer.exotel.com/docs/getting-started/quickstart-get-a-number) and [Exotel number-masking overview](https://exotel.com/use-cases/number-masking/).

## 5. Fair quotations, payment and fulfilment

### Quote shape

A quote should contain `currency`, `scope`, `lineItems[]`, `inspectionFee`, `labour`, `parts`, `taxes`, `platformFee`, `discounts`, `customerTotal`, `workerGross`, `workerNetEstimate`, `travelAssumption`, `durationEstimate`, `exclusions`, `warrantyTerms`, `validUntil`, `version`, and `requiresCustomerApproval`. Display what is fixed versus provisional. Use country-specific tax calculations; never hard-code GST for every service or region.

### Payment architecture

- Treat order/booking state and payment state as separate state machines.
- Use provider-hosted checkout/tokenized methods; never store CVV, UPI PIN, card credentials or raw bank passwords.
- Verify signed webhooks, idempotency keys, capture/refund state, settlement files and amount/currency consistency.
- Reconcile provider transactions daily; create an exception queue for duplicate, missing, reversed or partial transactions.
- Do not call a balance “escrow” or promise split/held funds unless the payment provider and legal arrangement expressly permit it.
- Show gross, each deduction, tax, platform fee, net earnings and payout timeline to the worker for every job.

## 6. Trust, verification and safeguarding

- Show separate badges: identity checked; skill demonstrated; certificate issuer checked; licence checked; business verified. Every badge records verifier, checked-at, scope, expiry and review status.
- For regulated categories, enforce current local licence requirements at onboarding and before offer/assignment. Keep unregulated skills open to practical demonstrations and portfolio evidence without forcing a degree.
- Use independent consented verification providers; never expose Aadhaar/PAN or raw documents on public profiles. Collect only the minimum attributes required for the purpose.
- Provide a worker safety report, customer safety report, protected in-app calling, emergency escalation, trusted-contact sharing and incident evidence.
- Offer insurance/benefit information and enrolment assistance only through lawful providers/programmes. Do not promise coverage or eligibility the platform cannot substantiate.
- Make customer and worker support reachable by a human for safety, fraud, payment and account access cases.

## 7. Indian regulatory and operational readiness

### Consumer grievances and e-commerce

As of this research snapshot, the Ministry of Consumer Affairs announced that the Consumer Protection (E-Commerce) (Amendment) Rules, 2026 take effect on **1 January 2027**. The official release describes NCH convergence, complaint-copy access, transparent sponsored listings/search, dark-pattern self-audits, consent for specified consumer-data uses and restrictions on unrelated bundled fees. The 2025 figure of 511,196 NCH e-commerce grievances is across the broad e-commerce sector, not specific to USEME's service category. Implement the relevant requirements before launch and have Indian counsel confirm the platform's exact legal classification and duties.

USEME operational controls should include a visible grievance officer, a complaint copy and ticket number, acknowledgement/resolution clocks consistent with applicable rules, escalation, appeal and readiness to integrate with the National Consumer Helpline convergence mechanism. Maintain a complaint register and publish anonymized platform-level performance.

### Data protection

Design around the DPDP principles described by MeitY: clear consent and transparency, purpose limitation, minimisation, accuracy, storage limitation, safeguards and accountability. The notified rules have a phased implementation timeline; get counsel to map each provision and effective date to the launch schedule. Build data-access/correction/erasure workflows, retention schedules, consent receipts, processor contracts, breach response, privacy notices and audit evidence now.

### Workers and social security

The ILO report recommends worker-friendly grievance mechanisms, human review and appeals for deactivation, recognition of weather/safety factors, transparent policies and systematic analysis of recurring issues. Build a worker support centre and emergency-cancellation path. Provide information about official social-security resources such as e-Shram only with current government links and no guarantee of benefit eligibility. Have labour counsel assess classification, wages, social-security and state-specific requirements.

### Category-specific compliance gates

Create a launch checklist for each category and jurisdiction: trade/professional licensing, police/background checks only where lawful and proportionate, GST/invoicing/tax rules, consumer warranty/returns, food safety and FSSAI for food operations, vehicle transport rules, petroleum storage/transport restrictions, healthcare advertising/privacy/practice rules and employment/recruitment obligations. Keep fuel, healthcare, regulated financial/legal services and any high-risk service disabled until local legal review and provider authorisation are complete.

## 8. Matching and ranking safeguards

- First apply hard eligibility filters: active account, requested skill, valid licence where required, declared service area, availability and safety/quality requirements.
- Rank the eligible group on clearly disclosed factors (skill fit, distance/route ETA, availability, quote, verified work history and customer preference); never use protected/sensitive traits or hidden proxy features.
- Randomize or rotate exposure within a reasonable suitability band to give new workers a chance; monitor offer distribution and conversion by experience level and geography.
- Label paid promotion as sponsored, separate it from organic relevance, and allow sorting/filtering.
- Store recommendation reasons and model/version; expose a short explanation and a route to challenge inaccurate profile/ranking data.
- Never let a model automatically suspend, permanently deactivate, withhold earned payouts or deny critical services without human review and an appeal.

## 9. What to launch first

Do not activate every vertical simultaneously. Recommended pilot:

**Pilot A:** one city, home plumbing/electrical/appliance services, and motorcycle/car emergency mechanics only after licensing/safety review. Limit the radius and service hours to the area where human support and a real replacement roster exist.

Before accepting public orders, run a closed pilot with approximately 30–50 customers, 30–50 independent workers and 10–15 small service businesses (recommended research sample, not a statistical target). Interview users after actual bookings and observe both sides of failed/cancelled jobs.

### Launch gates

- 100% of published services have a price/inspection/quotation policy and category eligibility checklist.
- Every worker sees the exact gross-to-net fee breakdown before accepting a job.
- Every customer sees the full quoted amount and all revisions before approval.
- 100% of active bookings have a named support/escalation route.
- Refund and payment reconciliation is tested end-to-end in gateway sandbox and production readiness review.
- No raw ID docs or private media are served publicly; malware/media scanning and deletion workflows are operational.
- Worker safety, customer safety, emergency cancellation and appeals have been exercised in drills.
- Support staffing covers published service hours; no unserviceable emergency promise.
- Privacy, consumer, labour, tax and category-specific legal sign-off exists for the actual launch market.

### Operating scorecard

Track weekly, split by category, neighbourhood, device and language where lawful:

- Search-to-available-provider rate; time to first qualified quote; quote acceptance; booking completion.
- Customer cancellation, worker cancellation, no-show and cancellation-after-travel rate.
- Rework within warranty period; parts/price complaint rate; refund time; dispute reopen rate.
- Worker net earnings per active hour (including travel and waiting assumptions), cancellation reimbursement, on-time payout and worker retention.
- Customer and worker safety incidents, time to human acknowledgement and time to resolution.
- New-worker exposure share; offer distribution fairness; appeals filed/upheld; wrongful suspension rate.
- App crash-free sessions, upload/notification delivery success, sync failures, API latency and support backlog.

## 10. Source notes

- [International Labour Organization, *Grievance-handling and Labour Dispute Resolution Mechanisms for Platform Workers in India* (2026)](https://www.ilo.org/sites/default/files/2026-10/ILO_GH-LDRM-Report_WEB_2.pdf) — qualitative worker grievance themes and recommendations.
- [Ministry of Consumer Affairs, E-Commerce Rules amendment announcement (10 September 2026)](https://www.pib.gov.in/PressReleaseIframePage.aspx?PRID=2308759&lang=2&reg=48) — effective date and consumer transparency/grievance changes.
- [Lok Sabha annexure: NCH e-commerce grievances](https://sansad.in/getFile/lsapps/loksabhaquestions/annex/188/AU4041_1jbDze.pdf) — official complaint series and types.
- [MeitY / PIB, DPDP Rules announcement (14 November 2025)](https://www.pib.gov.in/PressReleasePage.aspx?PRID=2190014&lang=2&reg=48) — data-protection principles and phased timeline.
- [Business Standard, Janpahal/GigWA platform-worker survey (3 September 2026)](https://www.business-standard.com/economy/news/platform-workers-face-high-occupational-risks-limited-protection-survey-126090301509_1.html) — survey findings on safety/insurance/training.
- [Mint, house-help marketplace customer experiences (10 July 2025)](https://www.livemint.com/companies/start-ups/uber-housekeeping-services-housekeeper-apps-startups-broomees-snabbit-pronto-urban-company-insta-help-bookmybai-meehelp-11752138582826.html) — reported cases of reliability, trust and refund concerns; anecdotal/customer interviews.
- [OWASP File Upload Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html) — secure media ingestion baseline.
- [Reddit, Delhi drain-cleaning price discussion](https://www.reddit.com/r/NewDelhi/comments/1txyyb9/booked_a_309_drain_cleaning_service_on_urban/) and [Hyderabad home-service discussion](https://www.reddit.com/r/hyderabad/comments/1mpv4zd/has_anyone_got_an_service_from_urban_company_app/) — individual anecdotes for hypotheses, not representative evidence.
