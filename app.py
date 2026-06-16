from flask import Flask, jsonify, render_template, request
import requests
from bs4 import BeautifulSoup
import time
import os

app = Flask(__name__)

# Feed URL
FEED_URL = "https://docs.cloud.google.com/feeds/bigquery-release-notes.xml"

# In-memory cache
feed_cache = {
    "data": None,
    "last_fetched": 0
}
CACHE_DURATION_SECS = 600  # 10 minutes cache

def parse_release_notes():
    response = requests.get(FEED_URL, timeout=15)
    response.raise_for_status()
    
    soup = BeautifulSoup(response.content, "xml")
    entries = soup.find_all("entry")
    
    parsed_entries = []
    
    for entry in entries:
        date_str = entry.find("title").text.strip() if entry.find("title") else "Unknown Date"
        updated_str = entry.find("updated").text.strip() if entry.find("updated") else ""
        
        # Link mapping
        link_el = entry.find("link", rel="alternate")
        link_href = link_el["href"] if link_el and "href" in link_el.attrs else ""
        
        content_el = entry.find("content")
        if not content_el:
            continue
            
        content_html = content_el.text
        content_soup = BeautifulSoup(content_html, "html.parser")
        
        updates = []
        current_type = None
        current_description_parts = []
        update_index = 0
        
        # Group siblings under <h3> tags
        for child in content_soup.children:
            if child.name is None:
                # NavigableString
                text = str(child).strip()
                if not text:
                    continue
                if current_type is None:
                    current_type = "General"
                current_description_parts.append(str(child))
            elif child.name == 'h3':
                # Save previous update if there's any content
                if current_description_parts:
                    updates.append({
                        "id": f"{date_str.replace(' ', '_')}-{update_index}",
                        "type": current_type or "General",
                        "content": "".join(current_description_parts).strip()
                    })
                    update_index += 1
                current_type = child.text.strip()
                current_description_parts = []
            else:
                if current_type is None:
                    current_type = "General"
                current_description_parts.append(str(child))
                
        # Save last update
        if current_description_parts:
            updates.append({
                "id": f"{date_str.replace(' ', '_')}-{update_index}",
                "type": current_type or "General",
                "content": "".join(current_description_parts).strip()
            })
            
        parsed_entries.append({
            "date": date_str,
            "updated": updated_str,
            "link": link_href,
            "updates": updates
        })
        
    return parsed_entries

@app.route("/")
def index():
    return render_template("index.html")

@app.route("/api/releases")
def get_releases():
    force_refresh = request.args.get("refresh", "false").lower() == "true"
    current_time = time.time()
    
    # Check if cache is valid and we're not forcing a refresh
    if feed_cache["data"] and not force_refresh and (current_time - feed_cache["last_fetched"] < CACHE_DURATION_SECS):
        return jsonify({
            "status": "success",
            "source": "cache",
            "last_fetched": feed_cache["last_fetched"],
            "data": feed_cache["data"]
        })
        
    try:
        data = parse_release_notes()
        feed_cache["data"] = data
        feed_cache["last_fetched"] = current_time
        return jsonify({
            "status": "success",
            "source": "network",
            "last_fetched": current_time,
            "data": data
        })
    except Exception as e:
        # If network fails but we have cached data, fall back to cache
        if feed_cache["data"]:
            return jsonify({
                "status": "warning",
                "message": f"Failed to fetch updates ({str(e)}). Serving stale cache.",
                "source": "stale_cache",
                "last_fetched": feed_cache["last_fetched"],
                "data": feed_cache["data"]
            })
        return jsonify({
            "status": "error",
            "message": str(e)
        }), 500

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5001, debug=True)
