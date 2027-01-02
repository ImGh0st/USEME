import { BadRequestException, ConflictException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { createHmac } from 'node:crypto';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { openSensitiveText, sealSensitiveText } from '../security/sensitive-encryption.js';
import { CancelPoolTripDto, CreatePoolTripDto, CreatePoolVehicleDto, JoinPoolTripDto, RespondPoolJoinRequestDto, ReviewPoolVehicleDocumentDto, SubmitPoolVehicleDocumentDto, UpdatePoolMarketRuleDto } from './pooling.dto.js';

const VEHICLES = new Set(['MOTORCYCLE','SCOOTER','AUTO_RICKSHAW','CAR','SUV','ELECTRIC_CAR','VAN','MINIBUS','BUS','PICKUP','TRUCK','TRACTOR','AGRICULTURAL_MACHINE','CONSTRUCTION_MACHINE','OTHER']);
const PASSENGER = new Set(['MOTORCYCLE','SCOOTER','AUTO_RICKSHAW','CAR','SUV','ELECTRIC_CAR','VAN','MINIBUS','BUS']);
const GOODS = new Set(['VAN','PICKUP','TRUCK','TRACTOR','AGRICULTURAL_MACHINE','CONSTRUCTION_MACHINE','OTHER']);
const USAGE = new Set(['PRIVATE_NON_TRANSPORT','COMMERCIAL_TRANSPORT','AGRICULTURAL','CONSTRUCTION']);
const DOCS = new Set(['DRIVER_LICENCE','REGISTRATION','MOTOR_INSURANCE','PERMIT','FITNESS','PUC','STATE_POOL_AUTHORIZATION','GOODS_CARRIAGE_PERMIT','GOODS_IN_TRANSIT_INSURANCE']);
const RULE_STATUSES = ['DISABLED','PENDING_LEGAL_REVIEW','PENDING_AUTHORIZATION','ACTIVE','SUSPENDED'];
const MODES = ['DIRECT_AGGREGATOR','INTEROPERABLE_NETWORK'];
const KINDS = ['PASSENGER','GOODS'];
type PoolDb = Prisma.TransactionClient | PrismaService;

function clean(v: unknown, label: string, max: number, required = false): string {
  const s = String(v ?? '').trim();
  if (required && !s) throw new BadRequestException(label + ' is required.');
  if (s.length > max) throw new BadRequestException(label + ' is too long.');
  return s;
}
function region(v: string): string {
  const s = clean(v, 'Region', 12, true).toUpperCase();
  if (!/^[A-Z]{2}-[A-Z0-9]{2,5}$/.test(s)) throw new BadRequestException('Region code is invalid.');
  return s;
}
function whole(v: unknown, label: string, max: number): number {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n < 1 || n > max) throw new BadRequestException(`${label} must be a whole number between 1 and ${max}.`);
  return n;
}
function eventJson(v: Record<string, unknown>): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;
}

@Injectable()
export class PoolingService {
  constructor(private readonly prisma: PrismaService) {}

  private fingerprint(value: string): string {
    const key = process.env.SENSITIVE_DATA_KEY?.trim() ?? '';
    if (Buffer.byteLength(key, 'utf8') < 24) throw new ServiceUnavailableException('Secure vehicle registration handling is not configured.');
    return createHmac('sha256', key).update(value, 'utf8').digest('hex');
  }

  private async audit(db: PoolDb, adminId: string, action: string, type: string, id: string, metadata: Record<string, unknown>) {
    await db.adminAuditLog.create({ data: { actorUserId: adminId, action, resourceType: type, resourceId: id, metadata: eventJson(metadata) } });
  }

  private async event(db: PoolDb, tripId: string, actorId: string | null, eventType: string, metadata: Record<string, unknown> = {}) {
    await db.poolTripEvent.create({ data: { poolTripId: tripId, actorUserId: actorId, eventType, metadata: eventJson(metadata) } });
  }

  private canServe(vehicleClass: string, kind: string) {
    return kind === 'PASSENGER' ? PASSENGER.has(vehicleClass) : kind === 'GOODS' ? GOODS.has(vehicleClass) : false;
  }

  private requiredDocs(usage: string, kind: string): string[] {
    const base = ['DRIVER_LICENCE','REGISTRATION','MOTOR_INSURANCE'];
    if (usage === 'PRIVATE_NON_TRANSPORT') return [...base,'STATE_POOL_AUTHORIZATION'];
    const commercial = [...base,'PERMIT','FITNESS','PUC'];
    if (kind === 'GOODS') commercial.push('GOODS_CARRIAGE_PERMIT','GOODS_IN_TRANSIT_INSURANCE');
    return commercial;
  }

  private async readiness(db: PoolDb, vehicleId: string, kind: string) {
    const vehicle = await db.poolVehicle.findUnique({ where: { id: vehicleId }, include: { documents: true } });
    if (!vehicle) return { ready: false, reason: 'Vehicle not found.', missing: ['VEHICLE'] };
    const docs = new Map(vehicle.documents.map((d) => [d.documentType, d]));
    const missing = this.requiredDocs(vehicle.usageType, kind).filter((type) => {
      const doc = docs.get(type);
      return !doc || doc.status !== 'VERIFIED' || Boolean(doc.expiresAt && doc.expiresAt.getTime() <= Date.now());
    });
    return { ready: missing.length === 0, reason: missing.length ? `Vehicle verification pending: ${missing.join(', ')}.` : '', missing };
  }

  async listRules(regionInput = 'IN-AP') {
    const code = region(regionInput);
    const rows = await this.prisma.poolMarketRule.findMany({
      where: { regionCode: code }, orderBy: [{ poolKind: 'asc' },{ vehicleClass: 'asc' }],
      select: { poolKind: true, vehicleClass: true, status: true }
    });
    return { regionCode: code, rules: rows.map((r) => ({ ...r, available: r.status === 'ACTIVE' })) };
  }

  async adminListRules() {
    return this.prisma.poolMarketRule.findMany({ orderBy: [{ regionCode: 'asc' },{ poolKind: 'asc' },{ vehicleClass: 'asc' }] });
  }

  async adminUpdateRule(adminId: string, regionInput: string, kindInput: string, vehicleInput: string, input: UpdatePoolMarketRuleDto) {
    const code = region(regionInput), kind = String(kindInput).toUpperCase(), vehicleClass = String(vehicleInput).toUpperCase();
    if (!KINDS.includes(kind) || !VEHICLES.has(vehicleClass) || !this.canServe(vehicleClass,kind)) throw new BadRequestException('Invalid pooling type or vehicle class.');
    const status = String(input.status).toUpperCase(), operatingMode = String(input.operatingMode ?? 'DIRECT_AGGREGATOR').toUpperCase();
    if (!RULE_STATUSES.includes(status) || !MODES.includes(operatingMode)) throw new BadRequestException('Invalid pooling market status or operating mode.');
    const legal = clean(input.legalReviewReference ?? '', 'Legal review reference',160);
    const authority = clean(input.transportAuthorityReference ?? '', 'Transport authority reference',160);
    const licence = clean(input.aggregatorLicenceReference ?? '', 'Aggregator licence reference',160);
    const insurance = clean(input.insuranceReviewReference ?? '', 'Insurance review reference',160);
    const note = clean(input.reviewNote,'Review note',1000,true);
    if (status === 'ACTIVE' && (!legal || !authority || !licence || !insurance || note.length < 40 || input.evidenceChecked !== true)) {
      throw new ConflictException('Activation requires reviewed legal, transport-authority, licensing and insurance evidence, a reasoned note, and explicit evidence confirmation.');
    }
    const result = await this.prisma.poolMarketRule.updateMany({
      where: { regionCode: code, poolKind: kind, vehicleClass },
      data: { operatingMode, status, legalReviewReference: legal, transportAuthorityReference: authority, aggregatorLicenceReference: licence, insuranceReviewReference: insurance, reviewNote: note }
    });
    if (result.count !== 1) throw new NotFoundException('Pooling market rule not found. This region/vehicle combination has not been configured.');
    await this.audit(this.prisma,adminId,'POOL_MARKET_RULE_UPDATED','pool_market_rule',`${code}:${kind}:${vehicleClass}`,{status,operatingMode,evidenceChecked:input.evidenceChecked===true});
    return this.prisma.poolMarketRule.findUnique({ where: { regionCode_poolKind_vehicleClass: { regionCode: code, poolKind: kind, vehicleClass } } });
  }

  private vehicleView(row: any) {
    return {
      id: row.id, ownerUserId: row.ownerUserId, vehicleClass: row.vehicleClass, usageType: row.usageType,
      registrationLast4: row.registrationLast4, seatCapacity: row.seatCapacity,
      payloadCapacityKg: row.payloadCapacityKg, verificationStatus: row.verificationStatus,
      createdAt: row.createdAt,
      ...(row.documents ? { documents: row.documents.map((d: any) => ({
        id:d.id,documentType:d.documentType,status:d.status,reviewNote:d.reviewNote,
        expiresAt:d.expiresAt,createdAt:d.createdAt,hasPrivateVaultReference:Boolean(d.providerReference)
      })) } : {})
    };
  }

  async createVehicle(userId: string, input: CreatePoolVehicleDto) {
    const vehicleClass = String(input.vehicleClass).toUpperCase(), usageType = String(input.usageType).toUpperCase();
    if (!VEHICLES.has(vehicleClass) || !USAGE.has(usageType)) throw new BadRequestException('Choose a supported vehicle class and use type.');
    const registration = clean(input.registrationNumber,'Registration number',16,true).replace(/[\s-]/g,'').toUpperCase();
    if (!/^[A-Z]{2}[0-9]{1,2}[A-Z0-9]{1,3}[0-9]{1,4}$/.test(registration)) throw new BadRequestException('Enter a valid vehicle registration format.');
    const seats = input.seatCapacity ?? null, payload = input.payloadCapacityKg ?? null;
    if (PASSENGER.has(vehicleClass) && (!seats || seats < 2)) throw new BadRequestException('Passenger vehicle capacity must include the driver and at least one passenger.');
    if (GOODS.has(vehicleClass) && !payload) throw new BadRequestException('Payload capacity in kilograms is required for this vehicle class.');
    if (seats !== null && (!Number.isSafeInteger(seats) || seats < 1 || seats > 80)) throw new BadRequestException('Seat capacity must be between 1 and 80.');
    if (payload !== null && (!Number.isSafeInteger(payload) || payload < 1 || payload > 100000)) throw new BadRequestException('Payload capacity must be between 1 and 100000 kg.');
    try {
      const row = await this.prisma.poolVehicle.create({ data: {
        ownerUserId:userId,vehicleClass,usageType,registrationEncrypted:sealSensitiveText(registration),
        registrationFingerprint:this.fingerprint(registration),registrationLast4:registration.slice(-4),
        seatCapacity:seats,payloadCapacityKg:payload,verificationStatus:'PENDING_REVIEW'
      }});
      return this.vehicleView(row);
    } catch (error: unknown) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') throw new ConflictException('This vehicle is already registered on USEME.');
      throw error;
    }
  }

  async listMyVehicles(userId: string) {
    const rows = await this.prisma.poolVehicle.findMany({
      where:{ownerUserId:userId},orderBy:{createdAt:'desc'},include:{documents:{orderBy:{documentType:'asc'}}}
    });
    return rows.map((r) => this.vehicleView(r));
  }

  async submitVehicleDocument(userId: string, vehicleId: string, input: SubmitPoolVehicleDocumentDto) {
    const vehicle = await this.prisma.poolVehicle.findFirst({where:{id:vehicleId,ownerUserId:userId},select:{id:true}});
    if(!vehicle) throw new NotFoundException('Vehicle not found.');
    const type=String(input.documentType).toUpperCase();
    if(!DOCS.has(type)) throw new BadRequestException('Unsupported vehicle document type.');
    const ref=clean(input.privateVaultReference,'Private vault reference',72,true);
    if(!/^vault:\/\/[A-Za-z0-9/_-]{10,52}$/.test(ref)) throw new BadRequestException('Use only an opaque private-vault reference, not a public URL or raw document number.');
    const expiresAt=input.expiresAt?new Date(input.expiresAt):null;
    if(expiresAt&&(!Number.isFinite(expiresAt.getTime())||expiresAt.getTime()<=Date.now())) throw new BadRequestException('Document expiry must be in the future.');
    const row=await this.prisma.poolVehicleDocument.upsert({
      where:{vehicleId_documentType:{vehicleId,documentType:type}},
      create:{vehicleId,documentType:type,providerReference:sealSensitiveText(ref),expiresAt,status:'PENDING_REVIEW'},
      update:{providerReference:sealSensitiveText(ref),expiresAt,status:'PENDING_REVIEW',reviewNote:'',reviewedBy:null}
    });
    await this.prisma.poolVehicle.update({where:{id:vehicleId},data:{verificationStatus:'PENDING_REVIEW'}});
    return {id:row.id,documentType:row.documentType,status:row.status,expiresAt:row.expiresAt,createdAt:row.createdAt};
  }

  async adminListVehicles() {
    const rows=await this.prisma.poolVehicle.findMany({
      take:200,orderBy:{createdAt:'desc'},include:{owner:{select:{displayName:true}}}
    });
    return rows.map((r)=>({...this.vehicleView(r),ownerName:r.owner.displayName}));
  }

  async adminListDocuments(vehicleId: string) {
    const exists=await this.prisma.poolVehicle.findUnique({where:{id:vehicleId},select:{id:true}});
    if(!exists) throw new NotFoundException('Vehicle not found.');
    const rows=await this.prisma.poolVehicleDocument.findMany({where:{vehicleId},orderBy:{documentType:'asc'}});
    return rows.map((r)=>({id:r.id,vehicleId:r.vehicleId,documentType:r.documentType,status:r.status,reviewNote:r.reviewNote,expiresAt:r.expiresAt,createdAt:r.createdAt,hasPrivateVaultReference:Boolean(r.providerReference)}));
  }

  async adminReviewVehicleDocument(adminId: string, vehicleId: string, documentId: string, input: ReviewPoolVehicleDocumentDto) {
    const status=String(input.status).toUpperCase(), note=clean(input.reviewNote,'Review note',1000,true);
    if(!['VERIFIED','REJECTED','EXPIRED'].includes(status)||note.length<12) throw new BadRequestException('Choose a valid status and provide a meaningful review note.');
    return this.prisma.$transaction(async (tx)=>{
      const doc=await tx.poolVehicleDocument.findFirst({where:{id:documentId,vehicleId}});
      if(!doc) throw new NotFoundException('Vehicle document not found.');
      if(status==='VERIFIED'&&(input.evidenceChecked!==true||!openSensitiveText(doc.providerReference).startsWith('vault://'))) {
        throw new ConflictException('A document cannot be verified unless its private-vault evidence was explicitly checked.');
      }
      if(status==='VERIFIED'&&doc.expiresAt&&doc.expiresAt.getTime()<=Date.now()) throw new ConflictException('An expired document cannot be verified.');
      await tx.poolVehicleDocument.update({where:{id:documentId},data:{status,reviewNote:note,reviewedBy:adminId}});
      const vehicle=await tx.poolVehicle.findUnique({where:{id:vehicleId}});
      if(!vehicle) throw new NotFoundException('Vehicle not found.');
      const kinds=PASSENGER.has(vehicle.vehicleClass)&&GOODS.has(vehicle.vehicleClass)?KINDS:PASSENGER.has(vehicle.vehicleClass)?['PASSENGER']:['GOODS'];
      const readiness=await Promise.all(kinds.map((k)=>this.readiness(tx,vehicleId,k)));
      const rejected=await tx.poolVehicleDocument.count({where:{vehicleId,status:'REJECTED'}});
      await tx.poolVehicle.update({where:{id:vehicleId},data:{verificationStatus:rejected?'REJECTED':readiness.some((x)=>x.ready)?'VERIFIED':'PENDING_REVIEW'}});
      await this.audit(tx,adminId,'POOL_VEHICLE_DOCUMENT_REVIEWED','pool_vehicle_document',documentId,{vehicleId,status,evidenceChecked:input.evidenceChecked===true,reviewNoteLength:note.length});
      return {id:documentId,vehicleId,documentType:doc.documentType,status,reviewNote:note,updatedAt:new Date()};
    });
  }

  private tripView(row: any) {
    return {
      id:row.id,hostUserId:row.hostUserId,hostName:row.host?.displayName,
      vehicleId:row.vehicleId,regionCode:row.regionCode,poolKind:row.poolKind,vehicleClass:row.vehicleClass,
      originArea:row.originArea,destinationArea:row.destinationArea,departureAt:row.departureAt,notes:row.notes,
      contributionMode:row.contributionMode,contributionAmountPaise:row.contributionAmountPaise.toString(),
      estimatedTripCostPaise:row.estimatedTripCostPaise?.toString()??null,seatsOffered:row.seatsOffered,
      seatsRemaining:row.seatsRemaining,cargoCapacityKg:row.cargoCapacityKg,cargoRemainingKg:row.cargoRemainingKg,
      status:row.status,publicationReason:row.publicationReason,createdAt:row.createdAt,updatedAt:row.updatedAt
    };
  }

  async createTrip(userId: string, input: CreatePoolTripDto) {
    const kind=String(input.poolKind).toUpperCase(), vehicle=await this.prisma.poolVehicle.findFirst({where:{id:input.vehicleId,ownerUserId:userId}});
    if(!KINDS.includes(kind)) throw new BadRequestException('Choose passenger or goods pooling.');
    if(!vehicle) throw new NotFoundException('Select a vehicle registered to your account.');
    if(!this.canServe(vehicle.vehicleClass,kind)) throw new BadRequestException('Vehicle class is not available for this pooling mode.');
    if(kind==='GOODS'&&vehicle.usageType!=='COMMERCIAL_TRANSPORT') throw new BadRequestException('Goods pooling is limited to commercial transport vehicles until other legal pathways are approved.');
    const code=region(input.regionCode),origin=clean(input.originArea,'Origin area',140,true),destination=clean(input.destinationArea,'Destination area',140,true);
    if(origin.toLowerCase()===destination.toLowerCase()) throw new BadRequestException('Origin and destination must be different.');
    const departure=new Date(input.departureAt);
    if(!Number.isFinite(departure.getTime())||departure.getTime()<=Date.now()) throw new BadRequestException('Departure must be a valid future date and time.');
    const notes=clean(input.notes??'','Trip notes',500),mode=String(input.contributionMode).toUpperCase(),amount=input.contributionAmountPaise,cost=input.estimatedTripCostPaise??0;
    if(!['COST_SHARE','REGULATED_FARE','COMMERCIAL_QUOTE'].includes(mode)) throw new BadRequestException('Invalid contribution mode.');
    for(const [label,value] of [['Contribution',amount],['Trip cost',cost]] as const) if(!Number.isSafeInteger(value)||value<0||value>10000000000) throw new BadRequestException(label+' must be a valid amount in paise.');
    if(amount<100) throw new BadRequestException('Contribution or quote must be at least ₹1.');
    if(mode==='COST_SHARE'&&cost<=0) throw new BadRequestException('Cost-sharing trips must disclose an estimated total trip cost.');
    if(mode!=='COST_SHARE'&&vehicle.usageType!=='COMMERCIAL_TRANSPORT') throw new BadRequestException('Only commercial vehicles may publish regulated fares or commercial quotes.');
    let seats:number|null=null,cargo:number|null=null;
    if(kind==='PASSENGER'){seats=whole(input.seatsOffered,'Seats offered',80);if(seats>=Number(vehicle.seatCapacity??0))throw new BadRequestException('Seats offered cannot include the driver or exceed vehicle capacity.');if(mode==='COST_SHARE'&&amount*seats>cost)throw new BadRequestException('Passenger contributions cannot exceed the declared estimated trip cost.');}
    else{cargo=whole(input.cargoCapacityKg,'Cargo capacity offered',Number(vehicle.payloadCapacityKg??0)||100000);if(cargo>Number(vehicle.payloadCapacityKg??0))throw new BadRequestException('Cargo offered exceeds registered payload capacity.');if(mode==='COST_SHARE'&&amount*Math.ceil(cargo/100)>cost)throw new BadRequestException('Shared goods contributions cannot exceed the disclosed trip cost.');}
    const row=await this.prisma.$transaction(async(tx)=>{
      const rule=await tx.poolMarketRule.findUnique({where:{regionCode_poolKind_vehicleClass:{regionCode:code,poolKind:kind,vehicleClass:vehicle.vehicleClass}}});
      const readiness=await this.readiness(tx,vehicle.id,kind);
      const publishable=rule?.status==='ACTIVE'&&readiness.ready;
      const status=publishable?'PUBLISHED':'DRAFT';
      const reason=!rule||rule.status!=='ACTIVE'?'This region and vehicle pooling mode is not legally enabled yet.':!readiness.ready?readiness.reason:'';
      const created=await tx.poolTrip.create({data:{
        hostUserId:userId,vehicleId:vehicle.id,regionCode:code,poolKind:kind,vehicleClass:vehicle.vehicleClass,
        originArea:origin,destinationArea:destination,departureAt:departure,notes,contributionMode:mode,
        contributionAmountPaise:BigInt(amount),estimatedTripCostPaise:cost?BigInt(cost):null,
        seatsOffered:seats,seatsRemaining:seats,cargoCapacityKg:cargo,cargoRemainingKg:cargo,status,publicationReason:reason
      },include:{host:{select:{displayName:true}}}});
      await this.event(tx,created.id,userId,'TRIP_CREATED',{status,poolKind:kind,vehicleClass:vehicle.vehicleClass,regionCode:code});
      return created;
    },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
    return this.tripView(row);
  }

  async listTrips(filters:{origin?:string;destination?:string;date?:string;kind?:string;regionCode?:string}) {
    const code=region(filters.regionCode??'IN-AP'),where:Prisma.PoolTripWhereInput={status:'PUBLISHED',regionCode:code,departureAt:{gt:new Date()}};
    const origin=clean(filters.origin??'','Origin search',140),destination=clean(filters.destination??'','Destination search',140);
    if(origin)where.originArea={contains:origin,mode:'insensitive'};
    if(destination)where.destinationArea={contains:destination,mode:'insensitive'};
    if(filters.date){const d=filters.date;if(!/^\d{4}-\d{2}-\d{2}$/.test(d))throw new BadRequestException('Search date must use YYYY-MM-DD.');const start=new Date(d+'T00:00:00.000Z');if(!Number.isFinite(start.getTime())||start.toISOString().slice(0,10)!==d)throw new BadRequestException('Search date is invalid.');const existingDeparture=where.departureAt as Prisma.DateTimeFilter;where.departureAt={gt:existingDeparture.gt,gte:start,lt:new Date(start.getTime()+86400000)};}
    if(filters.kind){const k=filters.kind.toUpperCase();if(!KINDS.includes(k))throw new BadRequestException('Invalid pooling kind.');where.poolKind=k;}
    const rows=await this.prisma.poolTrip.findMany({where,take:100,orderBy:{departureAt:'asc'},include:{host:{select:{displayName:true}}}});
    return rows.map((r)=>this.tripView(r));
  }

  async getTrip(id:string,viewerId:string) {
    const row=await this.prisma.poolTrip.findUnique({where:{id},include:{
      host:{select:{displayName:true}},joinRequests:{orderBy:{createdAt:'desc'},include:{requester:{select:{displayName:true}}}}
    }});
    if(!row||(row.hostUserId!==viewerId&&row.status!=='PUBLISHED'))throw new NotFoundException('Trip not found.');
    const trip:Record<string,unknown>=this.tripView(row);
    if(row.hostUserId===viewerId)trip.requests=row.joinRequests.map((r)=>({id:r.id,requesterUserId:r.requesterUserId,requesterName:r.requester.displayName,quantity:r.quantity,message:r.message,amountPaise:r.amountPaise.toString(),status:r.status,createdAt:r.createdAt}));
    else trip.myRequests=row.joinRequests.filter((r)=>r.requesterUserId===viewerId).map((r)=>({id:r.id,quantity:r.quantity,message:r.message,amountPaise:r.amountPaise.toString(),status:r.status,createdAt:r.createdAt}));
    return trip;
  }

  async listMine(userId:string) {
    const [hosted,joined]=await Promise.all([
      this.prisma.poolTrip.findMany({where:{hostUserId:userId},take:100,orderBy:{departureAt:'desc'},include:{host:{select:{displayName:true}},joinRequests:{orderBy:{createdAt:'desc'},include:{requester:{select:{displayName:true}}}}}}),
      this.prisma.poolJoinRequest.findMany({where:{requesterUserId:userId},take:100,orderBy:{createdAt:'desc'},include:{trip:{include:{host:{select:{displayName:true}}}}}})
    ]);
    return {
      hosted:hosted.map((t)=>({...this.tripView(t),requests:t.joinRequests.map((r)=>({id:r.id,requesterUserId:r.requesterUserId,requesterName:r.requester.displayName,quantity:r.quantity,message:r.message,amountPaise:r.amountPaise.toString(),status:r.status,createdAt:r.createdAt}))})),
      joined:joined.map((r)=>({...this.tripView(r.trip),myRequest:{id:r.id,quantity:r.quantity,message:r.message,amountPaise:r.amountPaise.toString(),status:r.status}}))
    };
  }

  async requestJoin(userId:string,tripId:string,input:JoinPoolTripDto) {
    try{return await this.prisma.$transaction(async(tx)=>{
      const trip=await tx.poolTrip.findUnique({where:{id:tripId}});
      if(!trip||trip.status!=='PUBLISHED'||trip.departureAt.getTime()<=Date.now())throw new ConflictException('This trip is not accepting pooling requests.');
      if(trip.hostUserId===userId)throw new BadRequestException('You cannot request your own trip.');
      const quantity=input.quantity,max=trip.poolKind==='PASSENGER'?12:100000;
      if(!Number.isSafeInteger(quantity)||quantity<1||quantity>max)throw new BadRequestException('Requested quantity is outside the supported range.');
      if(trip.poolKind==='PASSENGER'&&quantity>Number(trip.seatsRemaining??0))throw new ConflictException('Not enough seats remain.');
      if(trip.poolKind==='GOODS'&&quantity>Number(trip.cargoRemainingKg??0))throw new ConflictException('Not enough cargo capacity remains.');
      const message=clean(input.message??'','Request message',500);
      const amount=trip.poolKind==='PASSENGER'?trip.contributionAmountPaise*BigInt(quantity):(trip.contributionAmountPaise*BigInt(quantity)+99n)/100n;
      const created=await tx.poolJoinRequest.create({data:{poolTripId:tripId,requesterUserId:userId,quantity,message,amountPaise:amount}});
      await this.event(tx,tripId,userId,'JOIN_REQUESTED',{joinRequestId:created.id,quantity});
      return {id:created.id,tripId,quantity,amountPaise:created.amountPaise.toString(),currency:'INR',status:created.status,message:'Request sent. No payment is collected and no seat/capacity is reserved until the host accepts and a compliant payment flow is enabled.'};
    },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});}
    catch(error:unknown){if(error instanceof ConflictException||error instanceof BadRequestException)throw error;if(typeof error==='object'&&error!==null&&'code'in error&&error.code==='P2002')throw new ConflictException('You already requested this trip.');if(typeof error==='object'&&error!==null&&'code'in error&&error.code==='P2034')throw new ConflictException('Trip capacity changed concurrently. Refresh and retry.');throw error;}
  }

  async respond(userId:string,tripId:string,requestId:string,input:RespondPoolJoinRequestDto) {
    const action=String(input.decision).toUpperCase();
    if(!['ACCEPT','REJECT'].includes(action))throw new BadRequestException('Choose ACCEPT or REJECT.');
    try{await this.prisma.$transaction(async(tx)=>{
      const trip=await tx.poolTrip.findFirst({where:{id:tripId,hostUserId:userId}});
      if(!trip)throw new NotFoundException('Trip not found.');
      const req=await tx.poolJoinRequest.findFirst({where:{id:requestId,poolTripId:tripId,status:'PENDING'}});
      if(!req)throw new NotFoundException('Pending request not found.');
      if(action==='REJECT')await tx.poolJoinRequest.update({where:{id:requestId},data:{status:'REJECTED'}});
      else{
        if(trip.status!=='PUBLISHED')throw new ConflictException('Trip has no remaining capacity.');
        if(trip.poolKind==='PASSENGER'){
          const left=Number(trip.seatsRemaining??0);if(req.quantity>left)throw new ConflictException('Not enough seats remain.');
          const remaining=left-req.quantity;
          const changed=await tx.poolTrip.updateMany({where:{id:tripId,status:'PUBLISHED',seatsRemaining:{gte:req.quantity}},data:{seatsRemaining:remaining,status:remaining===0?'FULL':'PUBLISHED'}});
          if(changed.count!==1)throw new ConflictException('Seats were reserved by another accepted request.');
        }else{
          const left=Number(trip.cargoRemainingKg??0);if(req.quantity>left)throw new ConflictException('Not enough cargo capacity remains.');
          const remaining=left-req.quantity;
          const changed=await tx.poolTrip.updateMany({where:{id:tripId,status:'PUBLISHED',cargoRemainingKg:{gte:req.quantity}},data:{cargoRemainingKg:remaining,status:remaining===0?'FULL':'PUBLISHED'}});
          if(changed.count!==1)throw new ConflictException('Cargo capacity was reserved by another accepted request.');
        }
        await tx.poolJoinRequest.update({where:{id:requestId},data:{status:'ACCEPTED'}});
      }
      await this.event(tx,tripId,userId,action==='ACCEPT'?'JOIN_ACCEPTED':'JOIN_REJECTED',{joinRequestId:requestId});
    },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});}
    catch(error:unknown){if(error instanceof ConflictException||error instanceof NotFoundException||error instanceof BadRequestException)throw error;if(typeof error==='object'&&error!==null&&'code'in error&&error.code==='P2034')throw new ConflictException('Trip capacity changed while accepting the request.');throw error;}
    return this.getTrip(tripId,userId);
  }

  async cancel(userId:string,tripId:string,input:CancelPoolTripDto) {
    const reason=clean(input.reason,'Cancellation reason',300,true);
    await this.prisma.$transaction(async(tx)=>{
      const trip=await tx.poolTrip.findFirst({where:{id:tripId,hostUserId:userId}});
      if(!trip)throw new NotFoundException('Trip not found.');
      if(!['DRAFT','PUBLISHED','FULL'].includes(trip.status))throw new ConflictException('Trip cannot be cancelled.');
      const changed=await tx.poolTrip.updateMany({where:{id:tripId,hostUserId:userId,status:{in:['DRAFT','PUBLISHED','FULL']}},data:{status:'CANCELLED',publicationReason:reason}});
      if(changed.count!==1)throw new ConflictException('Trip status changed before cancellation.');
      await tx.poolJoinRequest.updateMany({where:{poolTripId:tripId,status:{in:['PENDING','ACCEPTED']}},data:{status:'CANCELLED'}});
      await this.event(tx,tripId,userId,'TRIP_CANCELLED',{reason});
    });
    return this.getTrip(tripId,userId);
  }
}
