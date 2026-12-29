# USEME — Worker protection, travel intermediation, pooling and revenue

This document adds the requested divisions to the USEME middleman model. It distinguishes implemented development workflows from regulated integrations that must remain disabled until authorization, contracts, credentials and operational controls exist.

## 1. Worker Protection / USEME Shield

USEME should help workers find suitable cover, report an incident, understand the policy and get human help with claim paperwork. It must not describe itself as an insurer or say a claim is approved. An incident report submitted to USEME is not itself a claim filed with the insurer.

### Protection stack to procure through authorized insurers / intermediaries

1. **Work-related personal accident cover:** accidental death, permanent total/partial disability, temporary total disability or weekly benefit (if offered), and eligible accident medical expenses.
2. **Group health cover:** hospitalization, surgery/day-care, pre- and post-hospitalization, ambulance and eligible network-hospital cashless/reimbursement benefits. OPD, dental, mental-health, maternity and pre-existing-condition treatment must be explicitly checked rather than assumed.
3. **Family cover:** optional spouse/dependant cover, with clearly stated extra premium, age limits and eligibility.
4. **Income protection:** hospital cash or an accident-related income-replacement benefit where available; explain waiting periods and duration caps.
5. **Death and disability support:** policy sum insured, nominee, dependant contacts, claim documents, exclusions and appeal path.
6. **Work liability / property cover:** customer-property damage, public/third-party liability, professional liability or employer's compensation where the service category and legal relationship require it.
7. **Vehicle and logistics cover:** motor third-party/comprehensive cover, passenger cover where required, goods-in-transit cover, loading/unloading risks and vehicle towing. These products are not substitutes for a worker's health policy.
8. **Emergency assistance:** 24/7 incident intake, hospital search, ambulance/help numbers, trusted-contact notification and a human case owner.

### Coverage display and claim flow

For each policy, the worker interface should display insurer name, policy number in masked form, insured members, policy period, sum insured, accident benefits, waiting periods, exclusions, sub-limits, network hospitals, cashless/reimbursement instructions, nominee and insurer/TPA helpline. Workers should receive a downloadable certificate and consent receipt.

Incident flow: SOS/emergency help -> report incident -> record booking/job link where relevant -> assist with insurer notification within policy deadline -> collect only necessary evidence with consent -> submit through insurer-authorized channel -> show claim status/reference -> human follow-up/appeal. Never let an AI model decide claim eligibility or deny assistance.

A work-related policy may require an accepted USEME job, a defined work period or specified travel to/from the job. The exact cover trigger must be stated by the insurer. Do not imply all incidents, off-duty activity or every journey is covered.

### India regulatory note

The Ministry of Labour and Employment stated on 29 January 2026 that the Code on Social Security, 2020 was enforced on 21 November 2025 and that the framework covers organized, unorganized, gig, platform and self-employed workers. Section 114 provides for schemes on life/disability, accident insurance, health/maternity and other benefits. That is a statutory framework for schemes; it does **not** mean every USEME worker automatically has an active policy or that every work incident is automatically reimbursed. Registration, eligibility, scheme notifications, aggregator contributions and State/Central implementation must be checked as USEME launches. See the [Ministry's 29 January 2026 circular](https://www.labour.gov.in/static/uploads/2026/03/d70bb9f7e87ec48bd64fde40329f9c09.pdf).

The MoRTH Motor Vehicles Aggregator Guidelines, 2025 specifically state that an aggregator within their scope must ensure at least ₹5 lakh health insurance and at least ₹10 lakh term insurance for each onboarded driver, subject to the Social Security Code provision prevailing when notified and implemented. These requirements are directed to onboarded drivers under the covered aggregator model; do not automatically extend this exact threshold to every USEME electrician, cleaner, freelance designer, company employee or travel agent. The Guidelines also require other driver/vehicle, permit, fitness, insurance, identity and safety controls. See the [official 2025 Guidelines](https://morth.nic.in/sites/default/files/circulars_document/MV-Aggregators-Guidelines-2025%20-%20English%20and%20Hindi.pdf).

Separate health insurance, personal accident, term life, employee compensation, public liability and social-security schemes have different insured events, eligibility, benefits and exclusions. USEME must show the insurer's actual policy wording and must never advertise “anything that happens at work is covered” unless the insurer contract genuinely provides that breadth. Work travel/commute coverage, off-duty cover, waiting periods, pre-existing conditions, OPD, room-rent caps, co-payments, exclusions and claim notice deadlines must be prominently explained.
### Implementation status

The development code contains worker protection options, consent records, encrypted incident narratives/locations, support cases and a human claim-guidance queue. It does **not** issue a policy, collect premiums, create insurer coverage, transmit insurer claims or guarantee reimbursement. Insurer/TPA/broker contracts, policy wording, claims APIs and secure medical-document intake remain blocked dependencies.

## 2. USEME Travel Connect — intermediary, not travel operator

USEME connects travellers with an authorized ticketing channel or verified travel agency. It does not provide transport, operate a fleet or own trains/buses/aircraft.

### Modes

- Rail / train tickets.
- Intercity and local bus tickets.
- Domestic and international flights.
- Ferry / water transport where local partner channels exist.
- Later: metro, event, attraction and other authorized ticket inventory.

### Booking design

1. Traveller searches dates, route, passenger count and preferences.
2. USEME searches a partner API where contracted, or routes the traveller to the official provider website/app using an allowed handoff.
3. If official live inventory is unavailable, a verified travel agent can submit an itemized quote only after the traveller opts in to share the itinerary.
4. Show base fare, taxes, provider fee, agent service fee, USEME fee, baggage, cancellation rules and quote expiry separately.
5. Traveller approves the exact itinerary and complete payable total.
6. Payment is routed through the authorized provider/PSP arrangement.
7. Confirm a ticket only after provider-issued booking confirmation/PNR or ticket number is validated through the contracted channel. An agent-submitted booking reference is not independent proof of issuance.
8. Provide cancellation, refund, disruption, rebooking and support workflows that follow the provider's actual rules.

IRCTC's published PSP/RSP model requires approval/registration and defines conditions for booking, customer acceptance, records and itemized charges. A public train-ticket website is not an unrestricted API. Airline and bus inventory likewise require the relevant approved agent/aggregator/API agreements. Do not scrape consumer apps, automate account logins, collect third-party passwords or imply that a deep link has issued a ticket.

### Revenue

Potential income: authorized partner/referral commission or a separately disclosed facilitation fee, only where the contract and applicable rules permit it. The fare itself should normally be paid to the authorized ticketing provider. Do not add undisclosed markups or double-charge a fee already included by the agent/provider.

### Implementation status

Development workflows exist for traveller request, explicit agency-sharing consent, agency verification, partner status, itemized quote, offer selection, agent-reported booking reference and support cases. IRCTC/bus/airline live search, ticket issuance, actual PNR validation and payment/refund APIs are not connected.

## 3. USEME Pool — shared mobility and shared cargo

USEME Pool is a matching/coordination layer. It does not own a vehicle or become the carrier merely by displaying a pool listing. Passenger ride-sharing and goods-capacity pooling are separate products and must not share one generic compliance rule.

### Passenger ride-sharing

Eligible vehicle classes to configure by market: motorcycle, scooter, auto-rickshaw, car, SUV, electric car, van, minibus and bus. A vehicle must only offer the number and kind of seats its registration, approved seating, insurance and safety equipment permit. Trucks, tractors, construction equipment and agricultural machines must not be assumed to be passenger vehicles.

Modes:
- **Genuine cost sharing:** a person already making a journey offers unused seats and a transparent contribution limited to a defensible share of trip costs. Do not disguise a commercial paid ride as cost sharing.
- **Commercial/regulated passenger service:** only by a duly authorized operator/driver/vehicle with the necessary State permissions and consumer protections.

### Shared goods / cargo

Eligible types are configurable for vans, pickups, trucks and specific agricultural/construction freight vehicles only where their registration and permits permit that use. The model supports requested cargo weight/space, loading windows, pickup/drop points, handling limits, prohibited goods screening, waybill/GST and goods-in-transit insurance checks. Dangerous/restricted goods need separate compliance and should be blocked by default.

### Passenger pooling operating controls

- Verify driver licence and identity, RC, permit/authorization, fitness, PUC, current motor insurance and applicable police/background checks.
- Verify vehicle class, approved seating, seat belts/helmet, passenger capacity and accessibility details.
- Route and time matching; pickup/drop area; detours, stop count and baggage constraints; clear contribution/fare before approval.
- OTP/check-in/out, trip status, masked calling, in-app messaging, trusted contact, emergency escalation and route deviation when supported by live location consent.
- Fair cancellation/no-show policies and a human appeal route; no unjustified worker penalty for safety refusal.
- No contact-number exposure in listing, notifications, API, logs or partner payloads.
- Customer and driver can report unsafe conduct; evidence is private and retention-limited.

The MoRTH 2025 Model Guidelines for Aggregators apply to aggregators operating within a State, include defined driver/vehicle/safety obligations, and allow non-transport motorcycles for passenger journeys only where the State Government allows it. The Guidelines describe a 80% minimum driver share of fare for driver-owned vehicles in the covered aggregator model. They also distinguish interoperable networks that do not directly onboard drivers/vehicles. USEME's current pool design does directly register vehicles, so it must not claim the interoperability exemption. A private cost-sharing carpool may have a different legal classification; obtain written Indian counsel/State transport advice before enabling it.

For Andhra Pradesh, no authoritative approval for the exact private-vehicle passenger-pooling model was identified in this research. All `IN-AP` market/vehicle rules are therefore seeded `PENDING_LEGAL_REVIEW`. This is not a claim that every form of carpooling is prohibited; it is a launch gate pending a written classification and State authority position.

### Implementation status

Development API, UI and admin screens support vehicle registration (encrypted number; only last four visible), document references, review statuses, market rules, trip drafts, enabled listings, passenger join requests, goods capacity requests, host accept/reject, cancellation, and append-only trip events. Tests verify passenger and goods workflows. Secure document upload/virus scan, authority validation, Google Maps route matching/ETA, live trip tracking, private calling/chat for pools, payments, refunds, insurance and actual permits are not connected. Until these exist, do not use development drafts as actual transport offers.

## 4. Monetization — usage plus transaction revenue

A sensible model is a free basic marketplace with charges for completed value, optional additional product tiers and business tooling. Do not charge users merely for searching or opening the app, and never monetize location, health, identity or private booking data.

| Revenue line | How USEME earns | Key control |
|---|---|---|
| Service marketplace | Disclosed commission on completed, reconciled work; optional customer convenience fee | Show gross quote, GST/tax if applicable, platform fee, worker deduction and net worker earning before acceptance |
| Travel | Contracted partner commission or disclosed service fee | Authorized partner contract; fare/taxes/agent/USEME fees itemized; no ticket issuance claim until confirmed |
| Passenger Pool | Only if legally authorized: permitted commission on eligible fare or disclosed fee | 80% driver fare-share control where MoRTH aggregator rules apply; State approval and settlement design first |
| Goods Pool | Contracted freight lead/transaction commission | Confirm freight operator role, GST, permits, cargo insurance and payment responsibility |
| Personal membership | Optional monthly/annual membership for genuinely useful perks | Keep basic access free; show renewal, billing cycle, cancellation and refund terms |
| Worker/Business plans | Optional tools: portfolio, analytics, team scheduling, recurring jobs, business seats | No pay-to-win ranking; don't force workers to pay to access basic jobs |
| Pay-per-use | Small disclosed fee for a completed premium use-case/transaction | Never bill a search click; customer sees fee before confirming; refund correctly on failure |
| Sponsored listings | Paid visibility | Clearly label sponsored; never confuse with organic AI ranking |

The app's configuration currently includes eight revenue rules, all disabled by default. It is not a charging engine: payment capture, platform ledger, split settlement, refunds, GST invoicing, reconciliation and payouts must be implemented and tested first. Passenger-pool commission is capped at 20% in configuration to preserve the 80% driver share where the aggregator guideline applies. No insurance referral commission is configured; only add such a revenue line after an appropriate IRDAI intermediary appointment/licence and insurer agreement are confirmed.

## 5. Official and primary research references

- Ministry of Road Transport & Highways: [Model Guidelines for Aggregators, 2025 (official PDF)](https://morth.nic.in/sites/default/files/circulars_document/MV-Aggregators-Guidelines-2025%20-%20English%20and%20Hindi.pdf) — State-level operation, vehicle/driver verification, insurance, fare share and State permission for non-transport motorcycles.
- IRCTC: [PSP/RSP e-ticketing integration policy (official PDF)](https://contents.irctc.co.in/en/Policy_for_e-ticketing_Service_Providers-2013.pdf) — use the current official partner registration and policy materials; the published model defines appointed PSPs/RSPs and API access.
- Ministry of Labour & Employment: [29 January 2026 Social Security Code circular (official PDF)](https://www.labour.gov.in/static/uploads/2026/03/d70bb9f7e87ec48bd64fde40329f9c09.pdf) — Code commencement and gig/platform worker social-security framework.
- IRDAI: [Insurance Web Aggregator Regulations](https://old.irdai.gov.in/ADMINCMS/cms/frmGeneral_NoYearList.aspx?DF=RL&mid=9.6.2), [Insurance Broker Regulations](https://old.irdai.gov.in/ADMINCMS/cms/frmGeneral_NoYearList.aspx?DF=RL&mid=9.3.1), and [Corporate Agent Regulations](https://old.irdai.gov.in/ADMINCMS/cms/frmGeneral_NoYearList.aspx?DF=RL&mid=38.2.3) — confirm the appropriate intermediary category and current product/distribution rules with counsel before selling or earning insurance commission.
- Andhra Pradesh Transport Department: [Travel Safe](https://www.aptransport.org/html/travelsafe.html), [contract carriage motor-cab permits](https://aptransport.org/html/permits-contractcarriage-motorcab-puccapermit.html) — request written State classification/permission for the precise pooling model before onboarding or publishing trips.

All provider agreements, State permissions, insurer policy wordings and legal classification are external prerequisites. This document is engineering guidance, not a legal opinion.
