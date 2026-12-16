import datetime
from sqlalchemy import (
    Column, Integer, String, Float, Text, Boolean, DateTime, ForeignKey, JSON, Index, UniqueConstraint
)
from sqlalchemy.dialects.postgresql import JSONB, ARRAY
from sqlalchemy.orm import relationship
from app.database import Base

JSONVariant = JSON().with_variant(JSONB, "postgresql")
TextArrayVariant = ARRAY(Text).with_variant(JSON, "sqlite")

class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String(255), unique=True, index=True, nullable=False)
    hashed_password = Column(String(255), nullable=False)
    full_name = Column(String(255), nullable=False)
    role = Column(String(50), nullable=False, default="buyer") # "seller", "buyer", "admin"
    phone = Column(String(50), nullable=True)
    builder_status = Column(String(50), nullable=True, index=True) # None | pending | approved | rejected | suspended
    email_verified = Column(Boolean, default=True, nullable=False)
    must_change_password = Column(Boolean, default=False, nullable=False)
    auth_provider = Column(String(30), default="local", nullable=False)
    google_sub = Column(String(255), nullable=True, index=True)
    is_active = Column(Boolean, default=True)
    is_test = Column(Boolean, default=False, index=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    # Relationships
    builder_profile = relationship("Builder", back_populates="user", uselist=False, cascade="all, delete-orphan")
    properties = relationship("Property", back_populates="seller", cascade="all, delete-orphan")
    enquiries_sent = relationship("Enquiry", back_populates="buyer", foreign_keys="Enquiry.buyer_id")
    wishlists = relationship("Wishlist", back_populates="buyer", cascade="all, delete-orphan")
    audit_logs = relationship("AuditLog", back_populates="user")


class Builder(Base):
    __tablename__ = "builders"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False, index=True)
    name = Column(String(255), nullable=False, index=True)
    registration_id = Column(String(120), nullable=True)
    description = Column(Text, nullable=True)
    website = Column(String(255), nullable=True)
    contact_email = Column(String(255), nullable=True)
    contact_phone = Column(String(50), nullable=True)
    is_test = Column(Boolean, default=False, index=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow)

    user = relationship("User", back_populates="builder_profile")
    properties = relationship("Property", back_populates="builder")


class Property(Base):
    __tablename__ = "properties"

    id = Column(Integer, primary_key=True, index=True)
    seller_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    builder_id = Column(Integer, ForeignKey("builders.id"), nullable=True, index=True)

    # A. Property identity
    name = Column(String(255), nullable=False, index=True)
    property_type = Column(String(50), nullable=False, index=True) # apartment, villa, residential_plot, agricultural_land, commercial
    state = Column(String(100), default="Andhra Pradesh")
    district = Column(String(100), default="Visakhapatnam")
    city = Column(String(100), default="Visakhapatnam", index=True)
    locality = Column(String(100), nullable=False, index=True)
    address = Column(Text, nullable=False)
    latitude = Column(Float, nullable=False)
    longitude = Column(Float, nullable=False)
    area = Column(Float, nullable=False)
    area_unit = Column(String(50), default="sq ft")
    road_access_m = Column(Float, nullable=True) # road frontage / access width in meters
    frontage_m = Column(Float, nullable=True)
    survey_number = Column(String(100), nullable=True)
    boundary_geojson = Column(JSON, nullable=True)

    # B. Pricing
    asking_price = Column(String(100), nullable=False) # e.g. "75 L - 1.2 Cr" or "85 Lakhs"
    price_unit = Column(String(50), default="INR")
    total_price = Column(Float, nullable=True) # Normalized numeric for sorting/filtering
    payment_terms = Column(String(255), nullable=True)
    additional_charges = Column(String(255), nullable=True)
    maintenance_charges = Column(String(255), nullable=True)
    availability_date = Column(String(100), default="Immediate")
    last_updated_date = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow)

    # C. Property details
    description = Column(Text, nullable=False)
    amenities = Column(JSON, default=list) # List of amenity strings
    utilities = Column(JSON, default=list) # Power backup, water supply, sewage, etc.
    floors = Column(Integer, nullable=True)
    towers = Column(Integer, nullable=True)
    unit_count = Column(Integer, nullable=True)
    construction_status = Column(String(100), default="Ready to Move") # Under Construction, Ready to Move, etc.

    # D. Evidence
    photos = Column(JSON, default=list) # List of {"url": ..., "caption": ...}
    site_plan_url = Column(String(500), nullable=True)
    brochure_url = Column(String(500), nullable=True)
    survey_sketch_url = Column(String(500), nullable=True)
    documents = Column(JSON, default=list) # List of {"name": ..., "url": ..., "tag": ..., "size": ...}

    # E. Seller / Project Information
    seller_name = Column(String(255), nullable=False)
    seller_contact = Column(String(255), nullable=False)
    possession_date = Column(String(100), default="Immediate")
    developer_profile = Column(Text, nullable=True)
    modules_data = Column(JSON, default=dict) # Portal modules: configs, towers, master plan, sustainability, etc.

    # Verification & Publishing Controls
    verification_status = Column(String(100), default="Seller provided / Unverified")
    status = Column(String(50), default="draft", index=True) # draft, submitted, approved, published, suspended
    version = Column(Integer, default=1, nullable=False)
    has_unpublished_changes = Column(Boolean, default=False, nullable=False)
    published_snapshot = Column(JSONVariant, nullable=True)
    is_demo = Column(Boolean, default=False, index=True)
    is_test = Column(Boolean, default=False, index=True)
    views_count = Column(Integer, default=0)

    # Normalized core builder fields (Phase 1 / Phase 3)
    rera_number = Column(String(120), nullable=True, index=True)
    usp = Column(Text, nullable=True)
    overview = Column(Text, nullable=True)
    acreage = Column(Float, nullable=True)
    ownership_info = Column(Text, nullable=True) # Private: never exposed to buyers or AI prompts
    plan_measurements = Column(Text, nullable=True)
    plan_description = Column(Text, nullable=True)
    plan_image_description = Column(Text, nullable=True)
    plan_email = Column(String(255), nullable=True)
    plan_date = Column(String(100), nullable=True)
    plan_status = Column(String(100), nullable=True)
    green_certification_stage = Column(String(150), nullable=True)
    fire_noc_type = Column(String(150), nullable=True)
    fire_noc_date = Column(String(100), nullable=True)
    data_hash = Column(String(64), nullable=True, index=True)
    field_provenance = Column(JSONVariant, default=dict) # {field_name: {origin, updated_at, ...}}
    extra_data = Column(JSONVariant, default=dict) # Genuinely free-form JSONB only
    form_schema_version = Column(Integer, nullable=True)

    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow)

    # Relationships
    seller = relationship("User", back_populates="properties")
    builder = relationship("Builder", back_populates="properties")
    enquiries = relationship("Enquiry", back_populates="property", cascade="all, delete-orphan")
    wishlists = relationship("Wishlist", back_populates="property", cascade="all, delete-orphan")
    research_jobs = relationship("ResearchJob", back_populates="property", cascade="all, delete-orphan")
    quality_issues = relationship("DataQualityIssue", back_populates="property", cascade="all, delete-orphan")
    research = relationship("PropertyResearch", back_populates="property", uselist=False, cascade="all, delete-orphan")
    intelligence_reports = relationship("PropertyIntelligenceReport", back_populates="property", cascade="all, delete-orphan")
    phases = relationship("PropertyPhase", back_populates="property", cascade="all, delete-orphan")
    blocks = relationship("Block", back_populates="property", cascade="all, delete-orphan")
    unit_types = relationship("UnitType", back_populates="property", cascade="all, delete-orphan")
    offers = relationship("Offer", back_populates="property", cascade="all, delete-orphan")
    commute_places = relationship("CommutePlace", back_populates="property", cascade="all, delete-orphan")
    amenity_items = relationship("Amenity", back_populates="property", cascade="all, delete-orphan")
    sustainability_items = relationship("SustainabilityFeature", back_populates="property", cascade="all, delete-orphan")
    safety_items = relationship("SafetyFeature", back_populates="property", cascade="all, delete-orphan")
    media_items = relationship("Media", back_populates="property", cascade="all, delete-orphan")
    document_records = relationship("Document", back_populates="property", cascade="all, delete-orphan")
    extracted_facts = relationship("ExtractedFact", back_populates="property", cascade="all, delete-orphan")
    discrepancy_records = relationship("Discrepancy", back_populates="property", cascade="all, delete-orphan")
    evidence_records = relationship("Evidence", back_populates="property", cascade="all, delete-orphan")
    analysis_jobs = relationship("AnalysisJob", back_populates="property", cascade="all, delete-orphan")
    analysis_results = relationship("AnalysisResult", back_populates="property", cascade="all, delete-orphan")


class Enquiry(Base):
    __tablename__ = "enquiries"

    id = Column(Integer, primary_key=True, index=True)
    property_id = Column(Integer, ForeignKey("properties.id"), nullable=False, index=True)
    buyer_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    buyer_name = Column(String(255), nullable=False)
    buyer_email = Column(String(255), nullable=False)
    buyer_phone = Column(String(50), nullable=True)
    message = Column(Text, nullable=False)
    seller_reply = Column(Text, nullable=True)
    status = Column(String(50), default="pending") # pending, responded
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow)

    # Relationships
    property = relationship("Property", back_populates="enquiries")
    buyer = relationship("User", back_populates="enquiries_sent", foreign_keys=[buyer_id])


class Wishlist(Base):
    __tablename__ = "wishlists"

    id = Column(Integer, primary_key=True, index=True)
    buyer_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    property_id = Column(Integer, ForeignKey("properties.id"), nullable=False, index=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    # Relationships
    buyer = relationship("User", back_populates="wishlists")
    property = relationship("Property", back_populates="wishlists")


class ResearchJob(Base):
    __tablename__ = "research_jobs"

    id = Column(Integer, primary_key=True, index=True)
    property_id = Column(Integer, ForeignKey("properties.id"), nullable=False, index=True)
    job_type = Column(String(100), default="Spatial Context & POI Discovery")
    status = Column(String(50), default="queued") # queued, in_progress, completed, failed
    result_summary = Column(Text, nullable=True)
    error_message = Column(Text, nullable=True)
    execution_time_ms = Column(Integer, nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow)

    property = relationship("Property", back_populates="research_jobs")


class PropertyResearch(Base):
    __tablename__ = "property_research"

    id = Column(Integer, primary_key=True, index=True)
    property_id = Column(Integer, ForeignKey("properties.id"), unique=True, nullable=False, index=True)
    status = Column(String(50), default="queued") # queued, in_progress, completed, partially_completed, failed
    
    # Reverse geocoding & address verification
    geocoding_data = Column(JSON, nullable=True)
    
    # Overpass POI discovery across categories & radii
    nearby_pois = Column(JSON, nullable=True)
    poi_summary = Column(JSON, nullable=True)
    
    # Air quality observations & pollutant breakdown
    air_quality_data = Column(JSON, nullable=True)
    
    # Connectivity metrics & key transit routes
    connectivity_data = Column(JSON, nullable=True)
    
    # Metadata, source timestamps & freshness
    source_metadata = Column(JSON, nullable=True)
    error_details = Column(Text, nullable=True)
    last_researched_at = Column(DateTime, default=datetime.datetime.utcnow)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow)

    property = relationship("Property", back_populates="research")


class DataSource(Base):
    __tablename__ = "data_sources"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(255), nullable=False)
    source_type = Column(String(100), nullable=False) # e.g. "OpenStreetMap Nominatim", "Open-Meteo Air Quality"
    status = Column(String(50), default="healthy") # healthy, degraded, offline
    latency_ms = Column(Integer, default=140)
    last_checked = Column(DateTime, default=datetime.datetime.utcnow)


class DataQualityIssue(Base):
    __tablename__ = "data_quality_issues"

    id = Column(Integer, primary_key=True, index=True)
    property_id = Column(Integer, ForeignKey("properties.id"), nullable=False, index=True)
    severity = Column(String(50), default="medium") # low, medium, high
    issue_description = Column(Text, nullable=False)
    status = Column(String(50), default="open") # open, resolved
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    property = relationship("Property", back_populates="quality_issues")


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True, index=True)
    action = Column(String(100), nullable=False) # e.g. "PROPERTY_CREATED", "STATUS_SUSPENDED", "ENQUIRY_SUBMITTED"
    target_type = Column(String(100), nullable=False) # e.g. "Property", "User", "Enquiry"
    target_id = Column(Integer, nullable=True)
    details = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    user = relationship("User", back_populates="audit_logs")


class PropertyIntelligenceReport(Base):
    __tablename__ = "intelligence_reports"

    id = Column(Integer, primary_key=True, index=True)
    property_id = Column(Integer, ForeignKey("properties.id"), nullable=False, index=True)
    buyer_id = Column(Integer, ForeignKey("users.id"), nullable=True, index=True)
    
    # Evidence & Prompt Versioning
    research_version = Column(String(100), nullable=True) # e.g. "v2-20261022T062000"
    prompt_version = Column(String(50), default="v3.0.0-buyer-analyst")
    model_name = Column(String(100), default="deepseek-flash")
    
    # Input snapshots
    evidence_snapshot = Column(JSON, nullable=False) # Full structured evidence layer with stable IDs
    preferences_snapshot = Column(JSON, nullable=True) # Buyer profile preferences (budget, commute, etc.)
    
    # Validated Output & Integrity
    report_json = Column(JSON, nullable=False) # Validated structured report matching Pydantic schema
    status = Column(String(50), default="completed") # completed, partial, failed, stale
    validation_status = Column(String(50), default="valid") # valid, repaired, invalid
    validation_notes = Column(JSON, nullable=True) # List of validation notices or repaired citations
    
    # Operational metrics
    execution_time_ms = Column(Integer, default=0)
    token_usage = Column(JSON, nullable=True) # {"prompt_tokens": ..., "completion_tokens": ..., "total_tokens": ...}
    is_stale = Column(Boolean, default=False)
    
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow)

    property = relationship("Property", back_populates="intelligence_reports")
    buyer = relationship("User")


class FeatureIntelligenceCacheEntry(Base):
    __tablename__ = "feature_intelligence_cache"

    id = Column(Integer, primary_key=True, index=True)
    cache_key = Column(String(255), unique=True, index=True, nullable=False)
    property_id = Column(Integer, ForeignKey("properties.id", ondelete="CASCADE"), index=True, nullable=False)
    module = Column(String(50), index=True, nullable=False)
    packet_hash = Column(String(64), nullable=False)
    packet_json = Column(JSON, nullable=False)
    response_json = Column(JSON, nullable=False)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    expires_at = Column(DateTime, nullable=False)

    property = relationship("Property")


class FeatureIntelligenceJob(Base):
    __tablename__ = "feature_intelligence_jobs"

    id = Column(Integer, primary_key=True, index=True)
    job_id = Column(String(100), unique=True, index=True, nullable=False)
    property_id = Column(Integer, ForeignKey("properties.id", ondelete="CASCADE"), index=True, nullable=False)
    status = Column(String(50), default="pending", index=True, nullable=False)  # pending, running, completed, failed
    modules = Column(JSON, nullable=False)
    results = Column(JSON, nullable=True)
    error = Column(Text, nullable=True)
    started_at = Column(DateTime, default=datetime.datetime.utcnow)
    finished_at = Column(DateTime, nullable=True)

    property = relationship("Property")


class PropertyPhase(Base):
    __tablename__ = "property_phases"

    id = Column(Integer, primary_key=True, index=True)
    property_id = Column(Integer, ForeignKey("properties.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(150), nullable=False)
    status = Column(String(100), nullable=True)
    completion_date = Column(String(100), nullable=True)
    units_count = Column(Integer, nullable=True)
    origin = Column(String(255), default="builder_entered", nullable=False)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    property = relationship("Property", back_populates="phases")
    blocks = relationship("Block", back_populates="phase")


class Block(Base):
    __tablename__ = "blocks"

    id = Column(Integer, primary_key=True, index=True)
    property_id = Column(Integer, ForeignKey("properties.id", ondelete="CASCADE"), nullable=False, index=True)
    phase_id = Column(Integer, ForeignKey("property_phases.id", ondelete="SET NULL"), nullable=True, index=True)
    name = Column(String(120), nullable=False)
    floors = Column(Integer, nullable=True)
    units_per_floor = Column(Integer, nullable=True)
    total_units = Column(Integer, nullable=True)
    lifts = Column(Integer, nullable=True)
    status = Column(String(100), nullable=True)
    origin = Column(String(255), default="builder_entered", nullable=False)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    property = relationship("Property", back_populates="blocks")
    phase = relationship("PropertyPhase", back_populates="blocks")


class UnitType(Base):
    __tablename__ = "unit_types"

    id = Column(Integer, primary_key=True, index=True)
    property_id = Column(Integer, ForeignKey("properties.id", ondelete="CASCADE"), nullable=False, index=True)
    bhk = Column(Integer, nullable=True)
    label = Column(String(120), nullable=False)
    carpet_area_sqft = Column(Float, nullable=True)
    super_builtup_sqft = Column(Float, nullable=True)
    balcony_sqft = Column(Float, nullable=True)
    facing = Column(String(80), nullable=True)
    base_price = Column(Float, nullable=True)
    floor_rise_per_sqft = Column(Float, nullable=True)
    plc_charges = Column(Float, nullable=True)
    total_price = Column(Float, nullable=True)
    towers_applicable = Column(String(255), nullable=True)
    origin = Column(String(255), default="builder_entered", nullable=False)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    property = relationship("Property", back_populates="unit_types")


class Offer(Base):
    __tablename__ = "offers"

    id = Column(Integer, primary_key=True, index=True)
    property_id = Column(Integer, ForeignKey("properties.id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)
    discount_text = Column(String(150), nullable=True)
    end_date = Column(String(100), nullable=True)
    image_url = Column(String(500), nullable=True)
    is_active = Column(Boolean, default=True)
    origin = Column(String(255), default="builder_entered", nullable=False)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    property = relationship("Property", back_populates="offers")


class CommutePlace(Base):
    __tablename__ = "commute_places"

    id = Column(Integer, primary_key=True, index=True)
    property_id = Column(Integer, ForeignKey("properties.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(255), nullable=False)
    category = Column(String(100), nullable=True)
    latitude = Column(Float, nullable=True)
    longitude = Column(Float, nullable=True)
    road_distance_km = Column(Float, nullable=True)
    duration_mins = Column(Integer, nullable=True)
    route_status = Column(String(50), default="pending") # ready, unavailable, pending
    origin = Column(String(255), default="builder_entered", nullable=False)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    property = relationship("Property", back_populates="commute_places")


class Amenity(Base):
    __tablename__ = "amenities"

    id = Column(Integer, primary_key=True, index=True)
    property_id = Column(Integer, ForeignKey("properties.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(200), nullable=False)
    category = Column(String(50), default="indoor", nullable=False) # indoor | outdoor
    is_available = Column(Boolean, default=True)
    details = Column(Text, nullable=True)
    origin = Column(String(255), default="builder_entered", nullable=False)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    property = relationship("Property", back_populates="amenity_items")


class SustainabilityFeature(Base):
    __tablename__ = "sustainability_features"

    id = Column(Integer, primary_key=True, index=True)
    property_id = Column(Integer, ForeignKey("properties.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(200), nullable=False)
    is_available = Column(Boolean, default=True)
    details = Column(Text, nullable=True)
    origin = Column(String(255), default="builder_entered", nullable=False)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    property = relationship("Property", back_populates="sustainability_items")


class SafetyFeature(Base):
    __tablename__ = "safety_features"

    id = Column(Integer, primary_key=True, index=True)
    property_id = Column(Integer, ForeignKey("properties.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(200), nullable=False)
    is_available = Column(Boolean, default=True)
    details = Column(Text, nullable=True)
    origin = Column(String(255), default="builder_entered", nullable=False)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    property = relationship("Property", back_populates="safety_items")


class Media(Base):
    __tablename__ = "media"

    id = Column(Integer, primary_key=True, index=True)
    property_id = Column(Integer, ForeignKey("properties.id", ondelete="CASCADE"), nullable=False, index=True)
    media_type = Column(String(50), default="photo", nullable=False) # photo | site_plan | survey_sketch | video
    url = Column(String(500), nullable=False)
    caption = Column(String(255), nullable=True)
    sort_order = Column(Integer, default=0)
    is_public = Column(Boolean, default=True)
    origin = Column(String(255), default="builder_entered", nullable=False)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    property = relationship("Property", back_populates="media_items")


class Document(Base):
    __tablename__ = "documents"

    id = Column(Integer, primary_key=True, index=True)
    property_id = Column(Integer, ForeignKey("properties.id", ondelete="CASCADE"), nullable=False, index=True)
    doc_type = Column(String(50), default="other", nullable=False) # brochure | floor_plan | rera_certificate | approval | price_sheet | other
    filename = Column(String(255), nullable=False)
    storage_path = Column(String(500), nullable=False)
    content_hash = Column(String(64), nullable=False, index=True)
    mime_type = Column(String(100), nullable=False)
    size_bytes = Column(Integer, nullable=False)
    is_public = Column(Boolean, default=False, index=True) # Private by default
    extraction_status = Column(String(50), default="pending", index=True) # pending | processing | completed | failed
    extraction_error = Column(Text, nullable=True)
    page_count = Column(Integer, nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow)

    property = relationship("Property", back_populates="document_records")
    pages = relationship("DocumentPage", back_populates="document", cascade="all, delete-orphan")
    facts = relationship("ExtractedFact", back_populates="document", cascade="all, delete-orphan")
    discrepancies = relationship("Discrepancy", back_populates="document", cascade="all, delete-orphan")


class DocumentPage(Base):
    __tablename__ = "document_pages"

    id = Column(Integer, primary_key=True, index=True)
    document_id = Column(Integer, ForeignKey("documents.id", ondelete="CASCADE"), nullable=False, index=True)
    page_number = Column(Integer, nullable=False)
    text_content = Column(Text, nullable=False, default="")
    tables_json = Column(JSONVariant, nullable=True)
    is_ocr = Column(Boolean, default=False)
    confidence = Column(Float, default=1.0)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    document = relationship("Document", back_populates="pages")


class ExtractedFact(Base):
    __tablename__ = "extracted_facts"

    id = Column(Integer, primary_key=True, index=True)
    document_id = Column(Integer, ForeignKey("documents.id", ondelete="CASCADE"), nullable=False, index=True)
    property_id = Column(Integer, ForeignKey("properties.id", ondelete="CASCADE"), nullable=False, index=True)
    fact_key = Column(String(120), nullable=False, index=True)
    fact_value = Column(Text, nullable=False)
    unit = Column(String(50), nullable=True)
    page_number = Column(Integer, nullable=False)
    exact_quote = Column(Text, nullable=False)
    confidence = Column(Float, default=0.0)
    is_ocr = Column(Boolean, default=False)
    quote_verified = Column(Boolean, default=False, index=True)
    builder_confirmed = Column(Boolean, default=False, index=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    document = relationship("Document", back_populates="facts")
    property = relationship("Property", back_populates="extracted_facts")


class Discrepancy(Base):
    __tablename__ = "discrepancies"

    id = Column(Integer, primary_key=True, index=True)
    property_id = Column(Integer, ForeignKey("properties.id", ondelete="CASCADE"), nullable=False, index=True)
    document_id = Column(Integer, ForeignKey("documents.id", ondelete="CASCADE"), nullable=False, index=True)
    fact_id = Column(Integer, ForeignKey("extracted_facts.id", ondelete="SET NULL"), nullable=True)
    field_name = Column(String(120), nullable=False, index=True)
    builder_value = Column(Text, nullable=True)
    document_value = Column(Text, nullable=False)
    page_number = Column(Integer, nullable=False)
    exact_quote = Column(Text, nullable=False)
    status = Column(String(50), default="pending", index=True) # pending | confirmed_doc | kept_builder | resolved
    resolved_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    resolved_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    property = relationship("Property", back_populates="discrepancy_records")
    document = relationship("Document", back_populates="discrepancies")


class Evidence(Base):
    __tablename__ = "evidence"

    id = Column(Integer, primary_key=True, index=True)
    property_id = Column(Integer, ForeignKey("properties.id", ondelete="CASCADE"), nullable=False, index=True)
    evidence_id = Column(String(120), nullable=False, index=True)
    family = Column(String(50), nullable=False, index=True) # builder | document | world | market | record
    label = Column(String(255), nullable=False)
    value_json = Column(JSONVariant, nullable=False)
    origin_type = Column(String(50), nullable=False) # builder_entered | document_extracted | provider | calculated
    origin_detail = Column(String(255), nullable=True) # e.g. file,page or provider,date
    source_date = Column(String(64), nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    property = relationship("Property", back_populates="evidence_records")


class AnalysisJob(Base):
    __tablename__ = "analysis_jobs"

    id = Column(Integer, primary_key=True, index=True)
    property_id = Column(Integer, ForeignKey("properties.id", ondelete="CASCADE"), nullable=False, index=True)
    module = Column(String(80), nullable=False, index=True)
    idempotency_key = Column(String(160), unique=True, index=True, nullable=False)
    status = Column(String(50), default="queued", index=True) # queued | running | completed | failed | dead_letter
    attempts = Column(Integer, default=0)
    max_attempts = Column(Integer, default=3)
    next_run_at = Column(DateTime, default=datetime.datetime.utcnow, index=True)
    timeout_seconds = Column(Integer, default=30)
    data_hash = Column(String(64), nullable=True)
    error_message = Column(Text, nullable=True)
    started_at = Column(DateTime, nullable=True)
    finished_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow)

    property = relationship("Property", back_populates="analysis_jobs")


class AnalysisResult(Base):
    __tablename__ = "analysis_results"

    id = Column(Integer, primary_key=True, index=True)
    property_id = Column(Integer, ForeignKey("properties.id", ondelete="CASCADE"), nullable=False, index=True)
    module = Column(String(80), nullable=False, index=True)
    data_hash = Column(String(64), nullable=False, index=True)
    result_json = Column(JSONVariant, nullable=False)
    status = Column(String(50), default="ready", index=True) # ready | stale | unavailable
    model_name = Column(String(120), nullable=True)
    execution_time_ms = Column(Integer, default=0)
    similarity_flagged = Column(Boolean, default=False, index=True)
    similarity_score = Column(Float, nullable=True)
    generated_at = Column(DateTime, default=datetime.datetime.utcnow)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    property = relationship("Property", back_populates="analysis_results")

    __table_args__ = (
        Index("ix_analysis_results_prop_mod_gen", "property_id", "module", "generated_at"),
    )


class AnalysisFeedback(Base):
    __tablename__ = "analysis_feedback"

    id = Column(Integer, primary_key=True, index=True)
    reviewer_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    target_type = Column(String(60), nullable=False, index=True) # section_analysis | advisor_read | standout | property_analysis_demo | comparison
    target_key = Column(String(200), nullable=False, index=True)
    property_id = Column(Integer, ForeignKey("properties.id", ondelete="SET NULL"), nullable=True, index=True)
    demo_sample = Column(String(80), nullable=True, index=True)
    module = Column(String(80), nullable=True, index=True)
    section = Column(String(120), nullable=True, index=True)
    analytical_move = Column(String(120), nullable=True, index=True)
    prompt_version = Column(String(80), nullable=True, index=True)
    model_name = Column(String(120), nullable=True)
    generated_by = Column(String(40), nullable=False, default="llm", index=True) # llm | calculation | demo
    content_hash = Column(String(64), nullable=False, index=True)
    content_snapshot = Column(JSONVariant, nullable=False)
    rating = Column(String(20), nullable=False, index=True) # good | average | bad
    proper = Column(String(20), nullable=True) # yes | partly | no
    tags = Column(TextArrayVariant, default=list, nullable=False)
    description = Column(Text, nullable=True)
    preferred_version = Column(Text, nullable=True)
    status = Column(String(30), default="new", nullable=False, index=True) # new | reviewed | actioned
    created_at = Column(DateTime, default=datetime.datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow, nullable=False)

    reviewer = relationship("User")

    __table_args__ = (
        UniqueConstraint("reviewer_id", "target_key", "content_hash", name="uq_analysis_feedback_reviewer_target_hash"),
        Index("ix_analysis_feedback_section_rating", "section", "rating"),
    )


class PropertyAnalysisJob(Base):
    __tablename__ = "property_analysis_jobs"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    source_type = Column(String(30), nullable=False, default="link") # link | text | picture
    source_url = Column(String(1000), nullable=True)
    status = Column(String(40), nullable=False, default="awaiting_confirmation", index=True) # awaiting_confirmation | confirmed | running | completed | blocked | failed | cancelled
    current_step = Column(String(120), nullable=True)
    blocked_reason = Column(String(255), nullable=True)
    extracted_fields = Column(JSONVariant, default=dict, nullable=False)
    confirmed_fields = Column(JSONVariant, default=dict, nullable=False)
    latitude = Column(Float, nullable=True)
    longitude = Column(Float, nullable=True)
    injection_flags = Column(JSONVariant, default=list, nullable=False)
    queries_run = Column(JSONVariant, default=list, nullable=False)
    research_log = Column(JSONVariant, default=list, nullable=False)
    evidence_ledger = Column(JSONVariant, default=list, nullable=False)
    result_json = Column(JSONVariant, nullable=True)
    image_path = Column(String(500), nullable=True)
    image_expires_at = Column(DateTime, nullable=True)
    timings_ms = Column(JSONVariant, default=dict, nullable=False)
    created_at = Column(DateTime, default=datetime.datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow, nullable=False)


class DomainReviewQueue(Base):
    __tablename__ = "domain_review_queue"

    id = Column(Integer, primary_key=True, index=True)
    domain = Column(String(255), unique=True, nullable=False, index=True)
    relevant_hits = Column(Integer, default=0, nullable=False)
    last_query = Column(String(300), nullable=True)
    status = Column(String(30), default="pending", nullable=False, index=True) # pending | reviewed
    last_seen_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow, nullable=False)


class UploadedFile(Base):
    __tablename__ = "uploaded_files"

    id = Column(Integer, primary_key=True, index=True)
    file_id = Column(String(150), unique=True, nullable=False, index=True)
    url = Column(String(500), nullable=False, index=True)
    file_type = Column(String(30), nullable=False)  # photo | document
    size_bytes = Column(Integer, nullable=True)
    owner_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow, nullable=False)


class BuilderApplication(Base):
    __tablename__ = "builder_applications"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False, index=True)
    company_name = Column(String(255), nullable=False, index=True)
    website = Column(String(255), nullable=True)
    address = Column(Text, nullable=False)
    gstin_cin = Column(String(100), nullable=True)
    rera_registration = Column(String(120), nullable=True)
    authorized_rep_name = Column(String(255), nullable=False)
    authorized_rep_phone = Column(String(50), nullable=False)
    documents = Column(JSONVariant, default=list, nullable=False)
    status = Column(String(30), default="pending", nullable=False, index=True)  # pending | approved | rejected | suspended
    admin_feedback = Column(Text, nullable=True)
    rejection_reason = Column(Text, nullable=True)
    reviewed_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    reviewed_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow, nullable=False)

    applicant = relationship("User", foreign_keys=[user_id])
    reviewer = relationship("User", foreign_keys=[reviewed_by])


class Notification(Base):
    __tablename__ = "notifications"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True)
    role_target = Column(String(50), nullable=True, index=True)  # e.g. "admin" for admin broadcast
    event_type = Column(String(100), nullable=False, index=True)
    title = Column(String(255), nullable=False)
    message = Column(Text, nullable=False)
    link_path = Column(String(500), nullable=True)
    is_read = Column(Boolean, default=False, nullable=False, index=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow, nullable=False, index=True)


class FormSection(Base):
    __tablename__ = "form_sections"

    id = Column(Integer, primary_key=True, index=True)
    section_key = Column(String(64), unique=True, nullable=False, index=True)
    title = Column(String(120), nullable=False)
    description = Column(Text, nullable=True)
    group_name = Column(String(64), nullable=False, default="project_info_1")
    sort_order = Column(Integer, nullable=False, default=0)
    is_required = Column(Boolean, nullable=False, default=False)
    is_system = Column(Boolean, nullable=False, default=False)
    is_active = Column(Boolean, nullable=False, default=True, index=True)
    created_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow, nullable=False)

    fields = relationship("FormField", back_populates="section", cascade="all, delete-orphan", order_by="FormField.sort_order")


class FormField(Base):
    __tablename__ = "form_fields"

    id = Column(Integer, primary_key=True, index=True)
    section_id = Column(Integer, ForeignKey("form_sections.id", ondelete="CASCADE"), nullable=False, index=True)
    field_key = Column(String(100), unique=True, nullable=False, index=True)
    label = Column(String(150), nullable=False)
    field_type = Column(String(32), nullable=False, default="text")
    tooltip = Column(Text, nullable=True)
    help_text = Column(Text, nullable=True)
    placeholder = Column(String(200), nullable=True)
    is_required = Column(Boolean, nullable=False, default=False)
    visible_to_buyers = Column(Boolean, nullable=False, default=True)
    is_system = Column(Boolean, nullable=False, default=False)
    is_active = Column(Boolean, nullable=False, default=True, index=True)
    storage_target = Column(String(128), nullable=False, default="modules_data.dynamic_fields")
    ai_role_tag = Column(String(64), nullable=False, default="none", index=True)
    validation = Column(JSONVariant, nullable=True)
    sort_order = Column(Integer, nullable=False, default=0)
    created_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow, nullable=False)

    section = relationship("FormSection", back_populates="fields")
    options = relationship("FormFieldOption", back_populates="field", cascade="all, delete-orphan", order_by="FormFieldOption.sort_order")


class FormFieldOption(Base):
    __tablename__ = "form_field_options"

    id = Column(Integer, primary_key=True, index=True)
    field_id = Column(Integer, ForeignKey("form_fields.id", ondelete="CASCADE"), nullable=False, index=True)
    option_value = Column(String(100), nullable=False)
    option_label = Column(String(150), nullable=False)
    sort_order = Column(Integer, nullable=False, default=0)
    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow, nullable=False)

    field = relationship("FormField", back_populates="options")


class FormSchemaVersion(Base):
    __tablename__ = "form_schema_versions"

    id = Column(Integer, primary_key=True, index=True)
    version_number = Column(Integer, unique=True, nullable=False, index=True)
    snapshot_json = Column(JSONVariant, nullable=False)
    notes = Column(Text, nullable=True)
    published_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    published_at = Column(DateTime, default=datetime.datetime.utcnow, nullable=False)




