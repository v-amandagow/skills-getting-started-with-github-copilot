import copy

import pytest
from fastapi.testclient import TestClient

import src.app as api


TEST_ACTIVITIES = {
    "Chess Club": {
        "description": "Practice chess",
        "schedule": "Fridays",
        "max_participants": 12,
        "participants": ["existing@example.com"],
    }
}


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(api, "activities", copy.deepcopy(TEST_ACTIVITIES))
    with TestClient(api.app) as test_client:
        yield test_client


def test_root_redirects_to_static_index(client):
    # Arrange
    expected_location = "/static/index.html"

    # Act
    response = client.get("/", follow_redirects=False)

    # Assert
    assert response.status_code == 307
    assert response.headers["location"] == expected_location


def test_get_activities_returns_activity_details(client):
    # Arrange
    expected_activities = copy.deepcopy(TEST_ACTIVITIES)

    # Act
    response = client.get("/activities")

    # Assert
    assert response.status_code == 200
    assert response.json() == expected_activities


def test_get_activities_returns_empty_object_when_there_are_no_activities(
    client, monkeypatch
):
    # Arrange
    monkeypatch.setattr(api, "activities", {})

    # Act
    response = client.get("/activities")

    # Assert
    assert response.status_code == 200
    assert response.json() == {}


def test_signup_adds_participant_and_returns_confirmation(client):
    # Arrange
    activity_name = "Chess Club"
    email = "student+club@example.com"

    # Act
    response = client.post(
        f"/activities/{activity_name}/signup", params={"email": email}
    )

    # Assert
    assert response.status_code == 200
    assert response.json() == {
        "message": f"Signed up {email} for {activity_name}"
    }
    assert api.activities[activity_name]["participants"] == [
        "existing@example.com",
        email,
    ]


def test_signup_returns_not_found_for_unknown_activity(client):
    # Arrange
    activity_name = "Unknown Club"

    # Act
    response = client.post(
        f"/activities/{activity_name}/signup",
        params={"email": "student@example.com"},
    )

    # Assert
    assert response.status_code == 404
    assert response.json()["detail"] == "Activity not found"


def test_signup_rejects_duplicate_participant_without_changing_state(client):
    # Arrange
    activity_name = "Chess Club"
    email = "existing@example.com"
    original_participants = api.activities[activity_name]["participants"].copy()

    # Act
    response = client.post(
        f"/activities/{activity_name}/signup", params={"email": email}
    )

    # Assert
    assert response.status_code == 400
    assert response.json()["detail"] == "Student already signed up for this activity"
    assert api.activities[activity_name]["participants"] == original_participants


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("post", "/activities/Chess%20Club/signup"),
        ("delete", "/activities/Chess%20Club/signup"),
    ],
)
def test_signup_and_unregister_require_email(client, method, path):
    # Arrange
    request = getattr(client, method)

    # Act
    response = request(path)

    # Assert
    assert response.status_code == 422
    assert response.json()["detail"][0]["loc"] == ["query", "email"]
