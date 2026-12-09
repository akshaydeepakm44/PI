import uuid
from fastapi.testclient import TestClient
from app.main import app
from app.database import SessionLocal
from app import models
from app.auth import hash_password, create_access_token


def test_customer_map_concern_and_admin_resolve():
    client = TestClient(app)
    suffix = uuid.uuid4().hex[:8]
    db = SessionLocal()
    try:
        buyer = models.User(
            email=f"map_buyer_{suffix}@example.com",
            hashed_password=hash_password("BuyerPass123!"),
            full_name="Map Buyer",
            role="buyer",
            is_active=True,
            is_test=True,
        )
        admin = models.User(
            email=f"map_admin_{suffix}@example.com",
            hashed_password=hash_password("AdminPass123!"),
            full_name="Map Admin",
            role="admin",
            is_active=True,
            is_test=True,
        )
        seller = models.User(
            email=f"map_seller_{suffix}@example.com",
            hashed_password=hash_password("SellerPass123!"),
            full_name="Map Seller",
            role="seller",
            builder_status="approved",
            is_active=True,
            is_test=True,
        )
        db.add_all([buyer, admin, seller])
        db.commit()
        db.refresh(buyer)
        db.refresh(admin)
        db.refresh(seller)

        prop = models.Property(
            seller_id=seller.id,
            name=f"Map Test Project {suffix}",
            property_type="apartment",
            city="Hyderabad",
            locality="Kokapet",
            address="Kokapet Main Road",
            latitude=17.39,
            longitude=78.32,
            area=1200.0,
            asking_price="85 L",
            description="Test property for map concern",
            seller_name="Map Seller",
            seller_contact="9876543210",
            status="published",
            is_test=True,
        )
        db.add(prop)
        db.commit()
        db.refresh(prop)

        buyer_headers = {"Authorization": f"Bearer {create_access_token({'sub': buyer.id, 'email': buyer.email, 'role': buyer.role})}"}
        admin_headers = {"Authorization": f"Bearer {create_access_token({'sub': admin.id, 'email': admin.email, 'role': admin.role})}"}
    finally:
        db.close()

    # Unauthenticated report blocked
    r_unauth = client.post(
        f"/api/properties/{prop.id}/map-concern",
        json={"area_label": "Kokapet, Hyderabad", "description": "Map pin is missing on directory", "issue_kind": "map_error"},
    )
    assert r_unauth.status_code == 401

    # Customer submits map concern
    r_create = client.post(
        f"/api/properties/{prop.id}/map-concern",
        headers=buyer_headers,
        json={"area_label": "Kokapet, Hyderabad", "description": "Map pin is shifted to wrong road", "issue_kind": "map_error"},
    )
    assert r_create.status_code == 201, r_create.text
    job = r_create.json()
    assert job["job_type"] == "Customer Map Concern"
    assert job["status"] == "reported"
    assert "Kokapet, Hyderabad" in job["result_summary"]
    assert "Map pin is shifted to wrong road" in job["result_summary"]
    assert job["error_message"] == "Map generation error"

    # Admin sees it in /api/admin/jobs
    r_list = client.get("/api/admin/jobs", headers=admin_headers)
    assert r_list.status_code == 200
    assert any(j["id"] == job["id"] for j in r_list.json())

    # Buyer cannot resolve
    r_forbid = client.patch(f"/api/admin/jobs/{job['id']}/resolve", headers=buyer_headers)
    assert r_forbid.status_code == 403

    # Admin resolves it
    r_resolve = client.patch(
        f"/api/admin/jobs/{job['id']}/resolve",
        headers=admin_headers,
        json={"resolution_note": "Updated coordinates"},
    )
    assert r_resolve.status_code == 200, r_resolve.text
    resolved = r_resolve.json()
    assert resolved["status"] == "resolved"
    assert "Updated coordinates" in resolved["result_summary"]
