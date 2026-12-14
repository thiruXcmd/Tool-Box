import { Link } from "react-router-dom";
import { Compass } from "lucide-react";
import { EmptyState } from "../components/common/Misc";
import { Button } from "../components/common/Button";
export default function NotFound() {
	return (
		<EmptyState
			icon={Compass}
			title="Page not found"
			description="This page doesn’t exist. It may have moved, or the link may be wrong."
			action={
				<Link to="/">
					<Button variant="primary">Back to dashboard</Button>
				</Link>
			}
			className="mt-10"
		/>
	);
}
